using Microsoft.Data.Sqlite;

namespace Petryankin.Api.Data;

public static class DatabaseConnection
{
    public static string Resolve(string? databaseUrl, string contentRoot)
    {
        if (string.IsNullOrWhiteSpace(databaseUrl))
        {
            return new SqliteConnectionStringBuilder
            {
                DataSource = Path.Combine(contentRoot, "startup.db")
            }.ToString();
        }

        if (databaseUrl.StartsWith("sqlite:///", StringComparison.OrdinalIgnoreCase))
        {
            var path = databaseUrl["sqlite:///".Length..];
            if (path != ":memory:" && !Path.IsPathRooted(path))
            {
                path = Path.GetFullPath(path, contentRoot);
            }

            return new SqliteConnectionStringBuilder { DataSource = path }.ToString();
        }

        return databaseUrl;
    }
}
