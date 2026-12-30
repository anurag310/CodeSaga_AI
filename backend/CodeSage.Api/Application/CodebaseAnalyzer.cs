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
            repo.AnalysisError = null;
            repo.UpdatedAt = DateTime.UtcNow;
            repo.LastCommit = await GetCommitAsync(root) ?? repo.LastCommit;
            var summary = $"{repo.Name} contains {files.Count:N0} source and project files across {language} with {framework}. Sage indexed {endpoints.Count} HTTP endpoints and {tables.Count} database tables. The project structure and dependency surface are ready to explore.";
            repo.Summary = summary;
            var architecture = JsonSerializer.Serialize(new { layers = BuildArchitectureLayers(root, files), endpoints = endpoints.Count, tables = tables.Count, analyzedFiles = files.Count });
            repo.ArchitectureJson = architecture;
            repo.FolderTreeJson = JsonSerializer.Serialize(folders);
            db.Activities.Add(new Activity { OwnerId = ownerId, RepositoryId = repo.Id, Kind = "analysis", Title = "AI analysis completed", Detail = $"{repo.Name} · {files.Count:N0} files · {language}" });
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Analyzed repository {RepositoryId}: {Files} files", repo.Id, files.Count);
            return new AnalyzeResult(repo.Id, repo.Status, summary, files.Count, bytes, language, framework, repo.FolderTreeJson, architecture);
        }
        catch (OperationCanceledException)
        {
            repo.Status = "Analysis cancelled";
            repo.AnalysisError = "Analysis was cancelled before it completed.";
            await db.SaveChangesAsync(CancellationToken.None);
            throw;
        }
        catch (Exception exception)
        {
            repo.Status = "Analysis failed";
            repo.AnalysisError = DescribeAnalysisFailure(exception);
            await db.SaveChangesAsync(CancellationToken.None);
            logger.LogWarning(exception, "Analysis failed for repository {RepositoryId}", repo.Id);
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
            start.Environment["GIT_TERMINAL_PROMPT"] = "0";
            start.ArgumentList.Add("-c"); start.ArgumentList.Add("http.followRedirects=false"); start.ArgumentList.Add("clone"); start.ArgumentList.Add("--depth=1"); start.ArgumentList.Add("--single-branch"); start.ArgumentList.Add("--no-tags"); start.ArgumentList.Add("--filter=blob:none"); start.ArgumentList.Add("--"); start.ArgumentList.Add(uri.ToString()); start.ArgumentList.Add(destination);
            using var process = System.Diagnostics.Process.Start(start) ?? throw new InvalidOperationException("Git is not installed on the API host.");
            var timeoutMinutes = int.TryParse(config["Repositories:CloneTimeoutMinutes"], out var configuredMinutes) ? Math.Clamp(configuredMinutes, 3, 30) : 10;
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromMinutes(timeoutMinutes));
            var stderr = process.StandardError.ReadToEndAsync();
            try { await process.WaitForExitAsync(timeout.Token); }
            catch (OperationCanceledException)
            {
                process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync(CancellationToken.None);
                if (ct.IsCancellationRequested) throw;
                throw new InvalidOperationException($"Repository cloning exceeded the {timeoutMinutes}-minute time limit. Check network access or increase Repositories:CloneTimeoutMinutes.");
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

    private static object[] BuildArchitectureLayers(string root, IReadOnlyCollection<string> files)
    {
        var relativePaths = files.Select(path => Path.GetRelativePath(root, path).Replace('\\', '/')).ToArray();
        return relativePaths.Select(path => path.Contains('/') ? path.Split('/')[0] : "Project root")
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(12)
            .Select(name => (object)new { name, modules = relativePaths.Where(path => (path.Contains('/') ? path.Split('/')[0] : "Project root").Equals(name, StringComparison.OrdinalIgnoreCase)).Select(path => path.Contains('/') ? path[(path.IndexOf('/') + 1)..] : path).Distinct(StringComparer.OrdinalIgnoreCase).Take(5).ToArray() })
            .ToArray();
    }

    private static string DescribeAnalysisFailure(Exception exception)
    {
        var message = exception switch
        {
            UnauthorizedAccessException => "The API could not read repository files. Check folder permissions and try again.",
            DirectoryNotFoundException => "The repository source folder was not found. Reconnect or upload the source again.",
            System.Net.Sockets.SocketException => "The repository host could not be reached. Check the repository URL and network access.",
            _ => exception.Message
        };
        return string.IsNullOrWhiteSpace(message) ? "Analysis failed without a detailed error. Check API logs for the repository analysis." : message.Length > 500 ? message[..500] : message;
    }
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
        var sources = files.ToArray();
        var orm = DetectOrm(sources);
        var tables = new Dictionary<string, TableSchema>(StringComparer.OrdinalIgnoreCase);
        foreach (var (path, content) in sources)
        {
            if (path.EndsWith(".sql", StringComparison.OrdinalIgnoreCase))
                ParseSqlSchema(path, content, tables);
            else if (path.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
                ParseEntityFrameworkSchema(path, content, tables);
        }

        return tables.Values.Take(150).Select(schema => new TableRecord
        {
            RepositoryId = repoId,
            Name = schema.Name,
            ColumnsJson = JsonSerializer.Serialize(schema.Columns),
            RelationshipsJson = JsonSerializer.Serialize(new { orm, relationships = schema.Relationships })
        }).ToList();
    }

    private static object DetectOrm(IReadOnlyCollection<(string Path, string Content)> sources)
    {
        var config = sources.FirstOrDefault(x => x.Path.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase)).Content ?? "";
        var joined = string.Join('\n', sources.Where(x => x.Path.EndsWith("package.json", StringComparison.OrdinalIgnoreCase) || x.Path.EndsWith("requirements.txt", StringComparison.OrdinalIgnoreCase) || x.Path.EndsWith("pyproject.toml", StringComparison.OrdinalIgnoreCase) || x.Path.EndsWith("pom.xml", StringComparison.OrdinalIgnoreCase) || x.Path.EndsWith("build.gradle", StringComparison.OrdinalIgnoreCase)).Select(x => x.Content));
        var candidates = new[]
        {
            ("Prisma", "prisma", "schema.prisma"), ("TypeORM", "typeorm", "typeorm"), ("Sequelize", "sequelize", "sequelize"),
            ("Drizzle ORM", "drizzle-orm", "drizzle.config"), ("SQLAlchemy", "sqlalchemy", "sqlalchemy"),
            ("Entity Framework Core", "Microsoft.EntityFrameworkCore", "DbContext")
        };
        var match = candidates.FirstOrDefault(candidate => joined.Contains(candidate.Item2, StringComparison.OrdinalIgnoreCase) || sources.Any(x => x.Path.Contains(candidate.Item3, StringComparison.OrdinalIgnoreCase)) || config.Contains(candidate.Item2, StringComparison.OrdinalIgnoreCase));
        return string.IsNullOrEmpty(match.Item1) ? new { name = "Not detected", source = "No supported ORM configuration found" } : new { name = match.Item1, source = "Detected from project files" };
    }

    private static void ParseSqlSchema(string path, string content, IDictionary<string, TableSchema> tables)
    {
        foreach (Match tableMatch in Regex.Matches(content, @"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[\[\""`]?\w+[\]\""`]?\.)?[\[\""`]?([\w]+)[\]\""`]?\s*\((?<body>.*?)\);", RegexOptions.IgnoreCase | RegexOptions.Singleline))
        {
            var name = tableMatch.Groups[1].Value;
            var schema = GetTable(tables, name, path);
            var body = tableMatch.Groups["body"].Value;
            var primaryKeys = Regex.Matches(body, @"PRIMARY\s+KEY\s*\((?<columns>[^)]*)\)", RegexOptions.IgnoreCase)
                .SelectMany(match => Regex.Matches(match.Groups["columns"].Value, @"[\[\""`]?([\w]+)[\]\""`]?").Select(column => column.Groups[1].Value))
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            foreach (var definition in SplitSqlDefinitions(body))
            {
                var fk = Regex.Match(definition, @"FOREIGN\s+KEY\s*\([\[\""`]?([\w]+)[\]\""`]?\)\s*REFERENCES\s+[\[\""`]?([\w.]+)[\]\""`]?\s*\([\[\""`]?([\w]+)[\]\""`]?");
                if (fk.Success)
                {
                    var column = fk.Groups[1].Value; var target = fk.Groups[2].Value.Split('.').Last(); var targetColumn = fk.Groups[3].Value;
                    schema.Relationships.Add(new { column, referencesTable = target, referencesColumn = targetColumn, cardinality = "many-to-one", source = path });
                    AddForeignKey(schema.Columns, column, target, targetColumn);
                    continue;
                }

                if (Regex.IsMatch(definition, @"^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|INDEX)\b", RegexOptions.IgnoreCase)) continue;
                var columnMatch = Regex.Match(definition, @"^[\[\""`]?([\w]+)[\]\""`]?\s+([\w]+(?:\s*\([^)]*\))?(?:\s+UNSIGNED)?)", RegexOptions.IgnoreCase);
                if (!columnMatch.Success) continue;
                var columnName = columnMatch.Groups[1].Value;
                var isPk = Regex.IsMatch(definition, @"\bPRIMARY\s+KEY\b", RegexOptions.IgnoreCase) || primaryKeys.Contains(columnName);
                var nullable = !isPk && !Regex.IsMatch(definition, @"\bNOT\s+NULL\b", RegexOptions.IgnoreCase);
                var defaultMatch = Regex.Match(definition, @"\bDEFAULT\s+([^\s,]+)", RegexOptions.IgnoreCase);
                UpsertColumn(schema.Columns, new { name = columnName, type = columnMatch.Groups[2].Value, key = isPk ? "PK" : (string?)null, nullable, defaultValue = defaultMatch.Success ? defaultMatch.Groups[1].Value.Trim('\'', '"') : null, sourcePath = path });
                var inlineFk = Regex.Match(definition, @"REFERENCES\s+[\[\""`]?([\w.]+)[\]\""`]?\s*\([\[\""`]?([\w]+)[\]\""`]?");
                if (inlineFk.Success)
                {
                    var target = inlineFk.Groups[1].Value.Split('.').Last(); var targetColumn = inlineFk.Groups[2].Value;
                    schema.Relationships.Add(new { column = columnName, referencesTable = target, referencesColumn = targetColumn, cardinality = "many-to-one", source = path });
                    AddForeignKey(schema.Columns, columnName, target, targetColumn);
                }
            }
        }
    }

    private static void ParseEntityFrameworkSchema(string path, string content, IDictionary<string, TableSchema> tables)
    {
        foreach (Match entity in Regex.Matches(content, @"(?:\[Table\(\""(?<table>[^\"" ]+)\""\)\]\s*)?public\s+(?:sealed\s+|abstract\s+)?class\s+(?<class>\w+)(?<body>.*?)(?=\n\s*public\s+(?:sealed\s+|abstract\s+)?class\s+|\z)", RegexOptions.Singleline))
        {
            var body = entity.Groups["body"].Value;
            if (!body.Contains("{", StringComparison.Ordinal)) continue;
            var tableName = entity.Groups["table"].Success ? entity.Groups["table"].Value : entity.Groups["class"].Value;
            var schema = GetTable(tables, tableName, path);
            var keyProperties = Regex.Matches(body, @"\[Key\]\s*(?:\[[^]]+\]\s*)*public\s+[\w?<>]+\s+(\w+)", RegexOptions.IgnoreCase).Select(m => m.Groups[1].Value).ToHashSet(StringComparer.OrdinalIgnoreCase);
            if (body.Contains("[Key]", StringComparison.OrdinalIgnoreCase) == false)
            {
                var conventional = Regex.Match(body, @"public\s+[\w?<>]+\s+(?:Id|" + Regex.Escape(tableName) + @"Id)\b", RegexOptions.IgnoreCase);
                if (conventional.Success) keyProperties.Add(conventional.Groups[0].Value.Split(' ').Last());
            }
            foreach (Match property in Regex.Matches(body, @"(?:\[(?<attrs>[^]]+)\]\s*)*public\s+(?<type>[\w?<>.]+)\s+(?<name>\w+)\s*\{", RegexOptions.IgnoreCase))
            {
                var type = property.Groups["type"].Value; var name = property.Groups["name"].Value; var attrs = property.Groups["attrs"].Value;
                if (type.Contains("ICollection<", StringComparison.OrdinalIgnoreCase) || type.EndsWith("[]", StringComparison.Ordinal)) continue;
                var target = Regex.Match(type, @"^(?:virtual\s+)?([A-Z]\w+)(?:\?|<.*>)?$");
                if (target.Success && target.Groups[1].Value != "String" && target.Groups[1].Value != "Guid")
                {
                    var fkName = name + "Id";
                    if (!schema.Columns.Any(c => c is IDictionary<string, object> d && d.TryGetValue("name", out var n) && string.Equals(n?.ToString(), fkName, StringComparison.OrdinalIgnoreCase)))
                        UpsertColumn(schema.Columns, new { name = fkName, type = "foreign key", key = "FK", nullable = true, defaultValue = (string?)null, sourcePath = path });
                    schema.Relationships.Add(new { column = fkName, referencesTable = target.Groups[1].Value, referencesColumn = "Id", cardinality = "many-to-one", source = path });
                    continue;
                }
                var isKey = keyProperties.Contains(name) || attrs.Contains("Key", StringComparison.OrdinalIgnoreCase);
                var nullable = type.EndsWith("?", StringComparison.Ordinal) || type is "string" or "String";
                UpsertColumn(schema.Columns, new { name, type = type.TrimEnd('?'), key = isKey ? "PK" : (string?)null, nullable, defaultValue = (string?)null, sourcePath = path });
            }
        }
    }

    private static TableSchema GetTable(IDictionary<string, TableSchema> tables, string name, string path)
    {
        if (!tables.TryGetValue(name, out var table)) tables[name] = table = new TableSchema(name, path);
        return table;
    }

    private static IEnumerable<string> SplitSqlDefinitions(string body)
    {
        var start = 0; var depth = 0; var quote = '\0';
        for (var index = 0; index < body.Length; index++)
        {
            var current = body[index];
            if (quote != '\0')
            {
                if (current == quote && (index == 0 || body[index - 1] != '\\')) quote = '\0';
                continue;
            }
            if (current is '\'' or '"' or '`') { quote = current; continue; }
            if (current == '(') { depth++; continue; }
            if (current == ')') { depth--; continue; }
            if (current != ',' || depth != 0) continue;
            var definition = body[start..index].Trim();
            if (definition.Length > 0) yield return definition;
            start = index + 1;
        }
        var finalDefinition = body[start..].Trim();
        if (finalDefinition.Length > 0) yield return finalDefinition;
    }

    private static void UpsertColumn(List<object> columns, object column)
    {
        var name = column.GetType().GetProperty("name")?.GetValue(column)?.ToString();
        if (name is null) return;
        var index = columns.FindIndex(existing => string.Equals(existing.GetType().GetProperty("name")?.GetValue(existing)?.ToString(), name, StringComparison.OrdinalIgnoreCase));
        if (index < 0) columns.Add(column); else columns[index] = column;
    }

    private static void AddForeignKey(List<object> columns, string name, string table, string targetColumn)
    {
        var index = columns.FindIndex(existing => string.Equals(existing.GetType().GetProperty("name")?.GetValue(existing)?.ToString(), name, StringComparison.OrdinalIgnoreCase));
        if (index < 0) return;
        var current = columns[index];
        var type = current.GetType().GetProperty("type")?.GetValue(current)?.ToString() ?? "unknown";
        var nullable = current.GetType().GetProperty("nullable")?.GetValue(current) as bool? ?? true;
        var defaultValue = current.GetType().GetProperty("defaultValue")?.GetValue(current)?.ToString();
        var sourcePath = current.GetType().GetProperty("sourcePath")?.GetValue(current)?.ToString() ?? "";
        columns[index] = new { name, type, key = $"FK → {table}.{targetColumn}", nullable, defaultValue, sourcePath };
    }

    private sealed class TableSchema(string name, string sourcePath)
    {
        public string Name { get; } = name;
        public string SourcePath { get; } = sourcePath;
        public List<object> Columns { get; } = [];
        public List<object> Relationships { get; } = [];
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
