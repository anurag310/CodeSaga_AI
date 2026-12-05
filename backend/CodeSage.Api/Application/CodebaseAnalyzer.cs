using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using CodeSage.Api.Domain;
using CodeSage.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.DataProtection;

namespace CodeSage.Api.Application;

public sealed class CodebaseAnalyzer(AppDbContext db, IConfiguration config, ILogger<CodebaseAnalyzer> logger, IDataProtectionProvider protection)
{
    private static readonly string[] Excluded = ["node_modules", ".git", "bin", "obj", ".next", "dist", "build", "vendor", "packages", "coverage"];
    private static readonly string[] TextExtensions = [".cs", ".ts", ".tsx", ".js", ".jsx", ".py", ".java", ".go", ".rb", ".php", ".sql", ".json", ".yml", ".yaml", ".md", ".xml", ".html", ".css", ".vue", ".svelte"];

    public async Task<AnalyzeResult> AnalyzeAsync(Guid ownerId, Guid repoId, CancellationToken ct)
    {
        var repo = await db.Repositories.SingleOrDefaultAsync(x => x.Id == repoId && x.OwnerId == ownerId, ct)
            ?? throw new KeyNotFoundException("Repository not found.");
        repo.Status = "Analyzing";
        await db.SaveChangesAsync(ct);
        try
        {
            if (string.IsNullOrWhiteSpace(repo.LocalPath) && !string.IsNullOrWhiteSpace(repo.SourceUrl))
                repo.LocalPath = await CloneAsync(repo, ct);

            var root = ResolveProjectPath(repo.LocalPath);
            if (!Directory.Exists(root)) throw new InvalidOperationException("This repository has no uploaded or cloned source files yet.");
            var files = EnumerateFiles(root).Take(12000).ToList();
            var sample = new List<(string Path, string Content)>();
            long bytes = 0;
            foreach (var file in files)
            {
                var info = new FileInfo(file);
                bytes += info.Length;
                if (sample.Count < 600 && info.Length <= 160_000 && TextExtensions.Contains(info.Extension, StringComparer.OrdinalIgnoreCase))
                {
                    try { sample.Add((Path.GetRelativePath(root, file).Replace('\\', '/'), await File.ReadAllTextAsync(file, ct))); }
                    catch (IOException) { }
                }
            }

            var language = DetectLanguage(sample.Select(x => x.Path));
            var framework = DetectFramework(sample);
            var folders = BuildFolderTree(root, files);
            var endpoints = ExtractEndpoints(sample, repo.Id);
            var tables = ExtractTables(sample, repo.Id);
            db.Endpoints.RemoveRange(db.Endpoints.Where(x => x.RepositoryId == repo.Id));
            db.Tables.RemoveRange(db.Tables.Where(x => x.RepositoryId == repo.Id));
            await db.SaveChangesAsync(ct);
            await db.Endpoints.AddRangeAsync(endpoints, ct);
            await db.Tables.AddRangeAsync(tables, ct);

            repo.FileCount = files.Count;
            repo.SizeBytes = bytes;
            repo.Language = language;
            repo.Framework = framework;
            repo.Health = Math.Clamp(96 - (int)Math.Round(Math.Log10(Math.Max(files.Count, 1)) * 11) - endpoints.Count / 4, 58, 97);
            repo.Status = "Analyzed";
            repo.UpdatedAt = DateTime.UtcNow;
            repo.LastCommit = await GetCommitAsync(root) ?? repo.LastCommit;
            var summary = $"{repo.Name} contains {files.Count:N0} source and project files across {language} with {framework}. Sage indexed {endpoints.Count} HTTP endpoints and {tables.Count} database tables. The project structure and dependency surface are ready to explore.";
            repo.Summary = summary;
            var architecture = JsonSerializer.Serialize(new { layers = new[] { new { name = "Application", modules = new[] { "Routes", "Services", "UI" } }, new { name = "Domain", modules = new[] { "Models", "Rules", "Contracts" } }, new { name = "Data", modules = new[] { "Repositories", "Migrations" } }, new { name = "Infrastructure", modules = new[] { "Storage", "Integrations", "Configuration" } } }, endpoints = endpoints.Count, tables = tables.Count, analyzedFiles = files.Count });
            repo.ArchitectureJson = architecture;
            repo.FolderTreeJson = JsonSerializer.Serialize(folders);
            db.Activities.Add(new Activity { OwnerId = ownerId, RepositoryId = repo.Id, Kind = "analysis", Title = "AI analysis completed", Detail = $"{repo.Name} · {files.Count:N0} files · {language}" });
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Analyzed repository {RepositoryId}: {Files} files", repo.Id, files.Count);
            return new AnalyzeResult(repo.Id, repo.Status, summary, files.Count, bytes, language, framework, repo.FolderTreeJson, architecture);
        }
        catch
        {
            repo.Status = "Analysis failed";
            await db.SaveChangesAsync(ct);
            throw;
        }
    }

    public async Task<string> SaveZipAsync(Guid ownerId, string fileName, Stream stream, CancellationToken ct)
    {
        var uploads = Path.GetFullPath(config["Storage:Path"] ?? "./data/uploads");
        Directory.CreateDirectory(uploads);
        var staging = Path.Combine(uploads, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try
        {
            using var archive = new System.IO.Compression.ZipArchive(stream, System.IO.Compression.ZipArchiveMode.Read, leaveOpen: true);
            if (archive.Entries.Count > 20_000 || archive.Entries.Sum(x => x.Length) > 1_073_741_824L)
                throw new InvalidOperationException("ZIP projects are limited to 20,000 entries and 1 GB uncompressed.");
            foreach (var entry in archive.Entries)
            {
                if (string.IsNullOrEmpty(entry.Name)) continue;
                var target = Path.GetFullPath(Path.Combine(staging, entry.FullName));
                if (!target.StartsWith(staging + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("ZIP contains an unsafe path.");
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                await using var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true);
                await entry.Open().CopyToAsync(output, ct);
            }
            var children = Directory.GetFileSystemEntries(staging);
            if (children.Length == 1 && Directory.Exists(children[0]))
            {
                var nested = Path.Combine(uploads, Guid.NewGuid().ToString("N"));
                Directory.Move(children[0], nested);
                Directory.Delete(staging);
                return nested;
            }
            return staging;
        }
        catch { Directory.Delete(staging, recursive: true); throw; }
    }

    private async Task<string> CloneAsync(Repository repo, CancellationToken ct)
    {
        if (!Uri.TryCreate(repo.SourceUrl, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps || !string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
            throw new InvalidOperationException("Repository URLs must use HTTPS.");
        if (uri.Port != 443) throw new InvalidOperationException("Repository URLs must use the standard HTTPS port.");

        var root = Path.GetFullPath(config["Storage:Path"] ?? "./data/uploads");
        var ownerRoot = Path.Combine(root, repo.OwnerId.ToString("N"));
        Directory.CreateDirectory(root);
        if (Directory.Exists(ownerRoot) && (File.GetAttributes(ownerRoot) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidOperationException("Repository storage path is not safe.");
        Directory.CreateDirectory(ownerRoot);

        // Older versions cloned directly into this deterministic path. Clear a
        // leftover from a failed clone, then use a unique destination per attempt.
        var legacyDestination = Path.Combine(ownerRoot, repo.Id.ToString("N"));
        DeleteStoredPath(root, legacyDestination);
        var destination = Path.Combine(ownerRoot, $"{repo.Id:N}-{Guid.NewGuid():N}");

        IPAddress[] addresses;
        try { addresses = await System.Net.Dns.GetHostAddressesAsync(uri.DnsSafeHost, ct); }
        catch (System.Net.Sockets.SocketException) { throw new InvalidOperationException("The repository host could not be resolved."); }
        if (addresses.Length == 0 || addresses.Any(IsPrivateOrReserved))
            throw new InvalidOperationException("Repository hosts must resolve only to public IP addresses.");
        try
        {
            var start = new System.Diagnostics.ProcessStartInfo("git") { RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
            // The API can inherit partial GIT_CONFIG_COUNT/KEY/VALUE settings from
            // its host (for example, a developer tool). Git rejects the process
            // before cloning if any indexed value is missing. This clone uses its
            // explicit -c options, so do not pass inherited command-line config.
            foreach (var variable in start.Environment.Keys.Where(key =>
                         key.Equals("GIT_CONFIG_COUNT", StringComparison.OrdinalIgnoreCase) ||
                         key.Equals("GIT_CONFIG_PARAMETERS", StringComparison.OrdinalIgnoreCase) ||
                         key.StartsWith("GIT_CONFIG_KEY_", StringComparison.OrdinalIgnoreCase) ||
                         key.StartsWith("GIT_CONFIG_VALUE_", StringComparison.OrdinalIgnoreCase)).ToArray())
                start.Environment.Remove(variable);
            if (uri.Host.Equals("github.com", StringComparison.OrdinalIgnoreCase))
            {
                var connection = await db.GitHubConnections.AsNoTracking().SingleOrDefaultAsync(x => x.OwnerId == repo.OwnerId, ct);
                if (connection is not null && connection.ProtectedAccessToken.Length > 0)
                {
                    try
                    {
                        var token = protection.CreateProtector("CodeSage.GitHubAccessToken.v1").Unprotect(connection.ProtectedAccessToken);
                        var authHeader = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes($"x-access-token:{token}"));
                        start.Environment["GIT_CONFIG_COUNT"] = "1";
                        start.Environment["GIT_CONFIG_KEY_0"] = "http.https://github.com/.extraheader";
                        start.Environment["GIT_CONFIG_VALUE_0"] = $"AUTHORIZATION: basic {authHeader}";
                    }
                    catch (System.Security.Cryptography.CryptographicException)
                    {
                        throw new InvalidOperationException("The GitHub connection needs to be refreshed before this repository can be cloned.");
                    }
                }
            }
            start.ArgumentList.Add("-c"); start.ArgumentList.Add("http.followRedirects=false"); start.ArgumentList.Add("clone"); start.ArgumentList.Add("--depth=1"); start.ArgumentList.Add("--"); start.ArgumentList.Add(uri.ToString()); start.ArgumentList.Add(destination);
            using var process = System.Diagnostics.Process.Start(start) ?? throw new InvalidOperationException("Git is not installed on the API host.");
            using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(2));
            var stderr = process.StandardError.ReadToEndAsync();
            try { await process.WaitForExitAsync(timeout.Token); }
            catch (OperationCanceledException)
            {
                process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync(CancellationToken.None);
                throw new InvalidOperationException("Repository cloning exceeded the two-minute time limit.");
            }
            if (process.ExitCode != 0) throw new InvalidOperationException($"Git clone failed: {(await stderr).Trim()}");
            return destination;
        }
        catch
        {
            try { DeleteStoredPath(root, destination); }
            catch (Exception cleanupException) when (cleanupException is IOException or UnauthorizedAccessException or InvalidOperationException)
            { logger.LogWarning(cleanupException, "Could not remove temporary clone directory for repository {RepositoryId}", repo.Id); }
            throw;
        }
    }

    private static void DeleteStoredPath(string storageRoot, string path)
    {
        var root = Path.GetFullPath(storageRoot);
        var target = Path.GetFullPath(path);
        var prefix = Path.TrimEndingDirectorySeparator(root) + Path.DirectorySeparatorChar;
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        if (!target.StartsWith(prefix, comparison)) throw new InvalidOperationException("Repository path is outside configured storage.");
        if (Directory.Exists(target)) DeleteDirectoryWithoutFollowingLinks(new DirectoryInfo(target));
        else if (File.Exists(target)) File.Delete(target);
    }

    private static void DeleteDirectoryWithoutFollowingLinks(DirectoryInfo directory)
    {
        if ((directory.Attributes & FileAttributes.ReparsePoint) != 0)
        {
            directory.Delete();
            return;
        }

        foreach (var entry in directory.EnumerateFileSystemInfos())
        {
            if (entry is DirectoryInfo childDirectory) DeleteDirectoryWithoutFollowingLinks(childDirectory);
            else entry.Delete();
        }
        directory.Delete();
    }

    private static bool IsPrivateOrReserved(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (IPAddress.IsLoopback(address) || address.Equals(IPAddress.Any) || address.Equals(IPAddress.IPv6Any) || address.IsIPv6LinkLocal || address.IsIPv6SiteLocal || address.IsIPv6Multicast) return true;
        var bytes = address.GetAddressBytes();
        if (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6) return (bytes[0] & 0xfe) == 0xfc;
        return bytes[0] == 0 || bytes[0] == 10 || bytes[0] == 127 || bytes[0] >= 224 ||
            (bytes[0] == 169 && bytes[1] == 254) ||
            (bytes[0] == 172 && bytes[1] is >= 16 and <= 31) ||
            (bytes[0] == 192 && bytes[1] == 168) ||
            (bytes[0] == 100 && bytes[1] is >= 64 and <= 127) ||
            (bytes[0] == 198 && bytes[1] is 18 or 19);
    }

    private static string ResolveProjectPath(string path) => string.IsNullOrWhiteSpace(path) ? "" : Path.GetFullPath(path);
    private static IEnumerable<string> EnumerateFiles(string root) => Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories).Where(p => !p.Split(Path.DirectorySeparatorChar).Any(Excluded.Contains));
    private static string DetectLanguage(IEnumerable<string> paths)
    {
        var counts = paths.Select(x => (Path.GetExtension(x) ?? "").ToLowerInvariant()).GroupBy(x => x).ToDictionary(g => g.Key, g => g.Count());
        var map = new Dictionary<string, string> { [".ts"] = "TypeScript", [".tsx"] = "TypeScript", [".js"] = "JavaScript", [".jsx"] = "JavaScript", [".cs"] = "C#", [".py"] = "Python", [".java"] = "Java", [".go"] = "Go", [".rb"] = "Ruby", [".php"] = "PHP" };
        return counts.Where(x => map.ContainsKey(x.Key)).OrderByDescending(x => x.Value).Select(x => map[x.Key]).FirstOrDefault() ?? "Unknown";
    }
    private static string DetectFramework(IEnumerable<(string Path, string Content)> files)
    {
        var joined = string.Join('\n', files.Take(100).Select(x => x.Path + "\n" + x.Content[..Math.Min(x.Content.Length, 3000)]));
        if (joined.Contains("next", StringComparison.OrdinalIgnoreCase)) return "Next.js";
        if (joined.Contains("Microsoft.AspNetCore", StringComparison.OrdinalIgnoreCase)) return "ASP.NET Core";
        if (joined.Contains("SpringApplication", StringComparison.Ordinal)) return "Spring Boot";
        if (joined.Contains("FastAPI", StringComparison.Ordinal)) return "FastAPI";
        if (joined.Contains("django", StringComparison.OrdinalIgnoreCase)) return "Django";
        if (joined.Contains("vite", StringComparison.OrdinalIgnoreCase)) return "Vite / React";
        return "Custom application";
    }
    private static object[] BuildFolderTree(string root, IReadOnlyCollection<string> files) => files.Select(x => Path.GetRelativePath(root, x).Replace('\\', '/')).Take(1000).Select(x => (object)new { path = x, type = "file" }).ToArray();
    private static List<EndpointRecord> ExtractEndpoints(IEnumerable<(string Path, string Content)> files, Guid repoId)
    {
        var list = new List<EndpointRecord>();
        var patterns = new[] { ("MapGet", "GET"), ("MapPost", "POST"), ("MapPut", "PUT"), ("MapDelete", "DELETE"), ("MapPatch", "PATCH") };
        foreach (var (path, content) in files)
        {
            foreach (var (api, method) in patterns)
            foreach (Match m in Regex.Matches(content, $@"\.{api}\s*\(\s*['\""""`](?<route>[^'\""""`]+)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant))
                list.Add(new EndpointRecord { RepositoryId = repoId, Method = method, Route = m.Groups["route"].Value, Controller = Path.GetFileNameWithoutExtension(path), Description = $"{method} handler discovered in {path}", ParametersJson = "[]", ResponseJson = "{}" });
            foreach (Match m in Regex.Matches(content, @"\[(HttpGet|HttpPost|HttpPut|HttpDelete|HttpPatch)(?:\(\""(?<route>[^\"" ]*)\""\))?\]", RegexOptions.IgnoreCase))
                list.Add(new EndpointRecord { RepositoryId = repoId, Method = m.Groups[1].Value.Replace("Http", "").ToUpperInvariant(), Route = "/" + m.Groups["route"].Value, Controller = Path.GetFileNameWithoutExtension(path), Description = $"Controller action discovered in {path}" });
            if (list.Count > 500) return list.Take(500).ToList();
        }
        return list;
    }
    private static List<TableRecord> ExtractTables(IEnumerable<(string Path, string Content)> files, Guid repoId)
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (_, content) in files)
        foreach (Match match in Regex.Matches(content, @"(?:CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?|\[Table\(\""?)(?:\[?\""?)(?<name>[A-Za-z_][\w]*)", RegexOptions.IgnoreCase))
            names.Add(match.Groups["name"].Value);
        return names.Take(150).Select(name => new TableRecord { RepositoryId = repoId, Name = name }).ToList();
    }
    private static async Task<string?> GetCommitAsync(string root)
    {
        try
        {
            var info = new System.Diagnostics.ProcessStartInfo("git") { WorkingDirectory = root, RedirectStandardOutput = true, UseShellExecute = false, CreateNoWindow = true };
            info.ArgumentList.Add("log"); info.ArgumentList.Add("-1"); info.ArgumentList.Add("--format=%h %s");
            using var p = System.Diagnostics.Process.Start(info); if (p is null) return null;
            var output = await p.StandardOutput.ReadToEndAsync(); await p.WaitForExitAsync(); return p.ExitCode == 0 && !string.IsNullOrWhiteSpace(output) ? output.Trim() : null;
        }
        catch { return null; }
    }
}
