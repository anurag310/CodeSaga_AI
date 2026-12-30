using System.Text;
using System.Text.RegularExpressions;

namespace CodeSage.Api.Common;

public sealed record SourceExcerpt(string Path, string Content);

/// <summary>Bounded lexical retrieval over a connected repository.</summary>
public sealed class RepositorySourceSearch
{
    private static readonly HashSet<string> Extensions = new(StringComparer.OrdinalIgnoreCase)
    { ".cs", ".ts", ".tsx", ".js", ".jsx", ".py", ".java", ".go", ".sql", ".rb", ".php", ".json", ".xml", ".yml", ".yaml", ".md", ".toml", ".txt", ".csproj", ".props", ".targets" };
    private static readonly HashSet<string> SkippedDirectories = new(StringComparer.OrdinalIgnoreCase)
    { ".git", "node_modules", "bin", "obj", ".next", "dist", "build", "vendor", "packages", "coverage" };
    private static readonly HashSet<string> StopWords = new(StringComparer.OrdinalIgnoreCase)
    { "about", "after", "also", "does", "from", "have", "into", "that", "them", "this", "what", "when", "where", "which", "with", "your", "project", "codebase", "explain", "find", "show", "please" };

    public async Task<IReadOnlyList<SourceExcerpt>> SearchAsync(string? root, string prompt, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(root) || !Directory.Exists(root)) return [];
        var terms = ExtractTerms(prompt);
        if (terms.Length == 0) return [];

        var candidates = new List<Candidate>();
        long totalBytes = 0;
        var fileCount = 0;
        foreach (var path in EnumerateFiles(root))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (++fileCount > 500 || totalBytes >= 12 * 1024 * 1024) break;
            if (!Extensions.Contains(Path.GetExtension(path)) || IsSensitive(path)) continue;
            var info = new FileInfo(path);
            if (info.Length > 256 * 1024 || totalBytes + info.Length > 12 * 1024 * 1024) continue;
            totalBytes += info.Length;

            try
            {
                var content = await File.ReadAllTextAsync(path, cancellationToken);
                var relativePath = Path.GetRelativePath(root, path).Replace('\\', '/');
                var score = Score(relativePath, content, terms);
                if (score > 0) candidates.Add(new Candidate(score, relativePath, content));
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        return candidates.OrderByDescending(x => x.Score)
            .ThenBy(x => x.Path, StringComparer.OrdinalIgnoreCase)
            .Take(4)
            .Select(x => new SourceExcerpt(x.Path, CreateExcerpt(x.Content, terms, 2800)))
            .ToArray();
    }

    public Task<IReadOnlyList<SourceExcerpt>> SearchDocumentationAsync(string? root, string kind, CancellationToken cancellationToken)
    {
        var query = kind.ToLowerInvariant() switch
        {
            "readme" => "README package.json csproj pyproject requirements go.mod pom.xml scripts commands setup tests entry point",
            "architecture documentation" => "Program Startup main application controller route service repository model dependency configuration architecture",
            "api documentation" => "controller endpoint route http method request response swagger api",
            "onboarding guide" => "README package.json csproj project structure tests commands entry point configuration",
            "deployment guide" => "Dockerfile docker compose pipeline workflow deployment appsettings environment build publish",
            _ => $"{kind} README package.json csproj Program controller service model"
        };
        return SearchAsync(root, query, cancellationToken);
    }

    private static IEnumerable<string> EnumerateFiles(string root)
    {
        var pending = new Stack<string>();
        pending.Push(root);
        var visitedDirectories = 0;
        while (pending.Count > 0 && visitedDirectories++ < 2000)
        {
            string[] entries;
            try { entries = Directory.GetFileSystemEntries(pending.Pop()); }
            catch (IOException) { continue; }
            catch (UnauthorizedAccessException) { continue; }

            foreach (var entry in entries)
            {
                FileAttributes attributes;
                try { attributes = File.GetAttributes(entry); }
                catch (IOException) { continue; }
                catch (UnauthorizedAccessException) { continue; }
                if ((attributes & FileAttributes.ReparsePoint) != 0) continue;
                if ((attributes & FileAttributes.Directory) != 0)
                {
                    if (!SkippedDirectories.Contains(Path.GetFileName(entry))) pending.Push(entry);
                    continue;
                }
                yield return entry;
            }
        }
    }

    private static string[] ExtractTerms(string prompt) => Regex.Matches(prompt.ToLowerInvariant(), @"[a-z0-9_]{3,}")
        .Select(match => Normalize(match.Value))
        .Where(term => term.Length >= 3 && !StopWords.Contains(term))
        .Distinct(StringComparer.Ordinal)
        .Take(12)
        .ToArray();

    private static int Score(string path, string content, IReadOnlyCollection<string> terms)
    {
        var bodyTerms = Regex.Matches(content.ToLowerInvariant(), @"[a-z0-9_]{3,}")
            .Select(match => Normalize(match.Value)).ToArray();
        var pathTerms = Regex.Matches(path.ToLowerInvariant(), @"[a-z0-9_]{3,}")
            .Select(match => Normalize(match.Value)).ToHashSet(StringComparer.Ordinal);
        return terms.Sum(term => bodyTerms.Count(candidate => candidate == term) + (pathTerms.Contains(term) ? 8 : 0));
    }

    private static string CreateExcerpt(string content, IReadOnlyCollection<string> terms, int maxCharacters)
    {
        if (content.Length <= maxCharacters) return content;
        var lines = content.Split('\n');
        var firstMatch = Array.FindIndex(lines, line => Regex.Matches(line.ToLowerInvariant(), @"[a-z0-9_]{3,}")
            .Select(match => Normalize(match.Value)).Any(terms.Contains));
        if (firstMatch < 0) return content[..maxCharacters];

        var start = Math.Max(0, firstMatch - 12);
        var excerpt = new StringBuilder();
        for (var index = start; index < lines.Length; index++)
        {
            var next = (excerpt.Length == 0 ? "" : "\n") + lines[index];
            if (excerpt.Length + next.Length > maxCharacters) break;
            excerpt.Append(next);
        }
        return (start > 0 ? "…\n" : "") + excerpt;
    }

    private static bool IsSensitive(string path)
    {
        var name = Path.GetFileName(path);
        return name.StartsWith(".env", StringComparison.OrdinalIgnoreCase) ||
            name.Contains("secret", StringComparison.OrdinalIgnoreCase) ||
            name.Contains("credential", StringComparison.OrdinalIgnoreCase) ||
            name.Equals("id_rsa", StringComparison.OrdinalIgnoreCase) ||
            new[] { ".pem", ".pfx", ".p12", ".key" }.Any(extension => name.EndsWith(extension, StringComparison.OrdinalIgnoreCase));
    }

    private static string Normalize(string value)
    {
        var term = value.ToLowerInvariant();
        if (term.StartsWith("auth", StringComparison.Ordinal)) return "auth";
        if (term.Length > 5 && term.EndsWith("ies", StringComparison.Ordinal)) return term[..^3] + "y";
        if (term.Length > 5 && term.EndsWith("ing", StringComparison.Ordinal))
        {
            term = term[..^3];
            if (term.Length > 3 && term[^1] == term[^2]) term = term[..^1];
            return term;
        }
        if (term.Length > 4 && term.EndsWith("ed", StringComparison.Ordinal)) return term[..^2];
        if (term.Length > 4 && term.EndsWith("es", StringComparison.Ordinal)) return term[..^2];
        if (term.Length > 4 && term.EndsWith('s') && !term.EndsWith("ss", StringComparison.Ordinal)) return term[..^1];
        if (term.Length > 4 && term.EndsWith('e')) return term[..^1];
        return term;
    }

    private sealed record Candidate(int Score, string Path, string Content);
}
