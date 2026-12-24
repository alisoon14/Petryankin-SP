using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Xunit;

[assembly: CollectionBehavior(DisableTestParallelization = true)]

public sealed class ApiTests
{
    [Fact]
    public async Task HttpAuthAndProjectCrudWorkWithOwnerIsolation()
    {
        await using var factory = new ApiFactory();
        using var client = factory.CreateClient();

        using var registration = new HttpRequestMessage(HttpMethod.Post, "/api/auth/register")
        {
            Content = JsonContent.Create(new { email = " Owner@Example.com ", password = "correct-horse-42" })
        };
        registration.Headers.Host = "projects.example.com";
        using var registered = await client.SendAsync(registration);
        Assert.Equal(HttpStatusCode.Created, registered.StatusCode);
        var owner = await registered.Content.ReadFromJsonAsync<AuthData>();
        Assert.NotNull(owner);
        Assert.Equal("owner@example.com", owner.User.Email);

        var other = await Register(client, "other@example.com");
        using var ownerClient = AuthorizedClient(factory, owner.AccessToken);
        using var otherClient = AuthorizedClient(factory, other.AccessToken);
        var scene = new
        {
            polygon = new[] { new { x = 0, z = 0 }, new { x = 20, z = 0 }, new { x = 10, z = 20 } },
            buildings = Array.Empty<object>()
        };
        using var createResponse = await ownerClient.PostAsJsonAsync("/api/projects", new
        {
            name = "Жилой квартал",
            location = "Казань",
            scene
        });
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        var project = await createResponse.Content.ReadFromJsonAsync<ProjectData>();
        Assert.NotNull(project);

        var ownerProjects = await ownerClient.GetFromJsonAsync<ProjectData[]>("/api/projects");
        Assert.Contains(ownerProjects!, item => item.Id == project.Id);
        Assert.Empty(await otherClient.GetFromJsonAsync<ProjectData[]>("/api/projects") ?? []);
        using var forbiddenGet = await otherClient.GetAsync($"/api/projects/{project.Id}");
        Assert.Equal(HttpStatusCode.NotFound, forbiddenGet.StatusCode);
        using var forbiddenUpdate = await otherClient.PutAsJsonAsync(
            $"/api/projects/{project.Id}", new { name = "Чужой проект" });
        Assert.Equal(HttpStatusCode.NotFound, forbiddenUpdate.StatusCode);
        using var forbiddenDelete = await otherClient.DeleteAsync($"/api/projects/{project.Id}");
        Assert.Equal(HttpStatusCode.NotFound, forbiddenDelete.StatusCode);

        using var updateResponse = await ownerClient.PutAsJsonAsync(
            $"/api/projects/{project.Id}", new { name = "Обновлённый квартал", scene });
        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
        var updated = await updateResponse.Content.ReadFromJsonAsync<ProjectData>();
        Assert.Equal("Обновлённый квартал", updated!.Name);
        Assert.Equal(3, updated.Scene.GetProperty("polygon").GetArrayLength());

        using var deleteResponse = await ownerClient.DeleteAsync($"/api/projects/{project.Id}");
        Assert.Equal(HttpStatusCode.OK, deleteResponse.StatusCode);
        Assert.Equal("ok", (await client.GetFromJsonAsync<JsonElement>("/health")).GetProperty("status").GetString());
    }

    [Fact]
    public async Task InvalidCredentialsAndSceneAreRejected()
    {
        await using var factory = new ApiFactory();
        using var client = factory.CreateClient();
        using var invalidPassword = await client.PostAsJsonAsync(
            "/api/auth/register", new { email = "user@example.com", password = "short" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalidPassword.StatusCode);

        var user = await Register(client, "scene-owner@example.com");
        using var authorized = AuthorizedClient(factory, user.AccessToken);
        using var invalidScene = await authorized.PostAsJsonAsync("/api/projects", new
        {
            name = "Плохая схема",
            location = "Москва",
            scene = new { polygon = new[] { new { x = 0, z = 0 }, new { x = 1, z = 1 } }, buildings = Array.Empty<object>() }
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalidScene.StatusCode);
    }

    [Fact]
    public async Task ExistingSqliteAccountsSessionsAndProjectsRemainAvailable()
    {
        await using var factory = new ApiFactory(SeedLegacyDatabase);
        using var client = factory.CreateClient();

        using var profileRequest = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        profileRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", "legacy-session-token");
        using var profileResponse = await client.SendAsync(profileRequest);
        Assert.Equal(HttpStatusCode.OK, profileResponse.StatusCode);
        var profile = await profileResponse.Content.ReadFromJsonAsync<UserData>();
        Assert.Equal("legacy@example.com", profile!.Email);

        using var projectRequest = new HttpRequestMessage(HttpMethod.Get, "/api/projects");
        projectRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", "legacy-session-token");
        var projects = await (await client.SendAsync(projectRequest)).Content.ReadFromJsonAsync<ProjectData[]>();
        Assert.Single(projects!);
        Assert.Equal("Существующий проект", projects![0].Name);

        using var loginResponse = await client.PostAsJsonAsync("/api/auth/login", new
        {
            email = "legacy@example.com",
            password = "legacy-password-42"
        });
        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);
    }

    private static async Task<AuthData> Register(HttpClient client, string email)
    {
        using var response = await client.PostAsJsonAsync(
            "/api/auth/register", new { email, password = "correct-horse-42" });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<AuthData>())!;
    }

    private static HttpClient AuthorizedClient(ApiFactory factory, string token)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private static void SeedLegacyDatabase(string path)
    {
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path }.ToString());
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            CREATE TABLE users (
                id INTEGER NOT NULL PRIMARY KEY,
                email VARCHAR(320) NOT NULL UNIQUE,
                password_hash VARCHAR(255) NOT NULL,
                created_at DATETIME NOT NULL
            );
            CREATE TABLE auth_sessions (
                token_hash VARCHAR(64) NOT NULL PRIMARY KEY,
                user_id INTEGER NOT NULL,
                expires_at DATETIME NOT NULL
            );
            CREATE TABLE projects (
                id INTEGER NOT NULL PRIMARY KEY,
                name VARCHAR(200) NOT NULL,
                location VARCHAR(255) NOT NULL,
                status VARCHAR(50) NOT NULL,
                description VARCHAR(2000),
                created_at DATETIME,
                owner_id INTEGER,
                scene_json TEXT NOT NULL DEFAULT '{}'
            );
            """;
        command.ExecuteNonQuery();

        command.CommandText = """
            INSERT INTO users (id, email, password_hash, created_at)
            VALUES (1, 'legacy@example.com', $passwordHash, '2025-01-01 12:00:00');
            INSERT INTO auth_sessions (token_hash, user_id, expires_at)
            VALUES ($tokenHash, 1, '2099-01-01 12:00:00');
            INSERT INTO projects (id, name, location, status, description, created_at, owner_id, scene_json)
            VALUES (1, 'Существующий проект', 'Казань', 'Планирование', '', '2025-01-01 12:00:00',
                    1, '{"polygon":[],"buildings":[]}');
            """;
        command.Parameters.AddWithValue("$passwordHash", Petryankin.Api.Services.PasswordService.Hash("legacy-password-42"));
        command.Parameters.AddWithValue("$tokenHash", Petryankin.Api.Services.PasswordService.HashToken("legacy-session-token"));
        command.ExecuteNonQuery();
    }

    private sealed class ApiFactory : WebApplicationFactory<Program>
    {
        private readonly string? _originalDatabaseUrl = Environment.GetEnvironmentVariable("DATABASE_URL");
        private readonly string _databasePath = Path.Combine(
            Path.GetTempPath(), $"petryankin-test-{Guid.NewGuid():N}.db");

        public ApiFactory(Action<string>? initializeDatabase = null)
        {
            Environment.SetEnvironmentVariable("DATABASE_URL", $"sqlite:///{_databasePath.Replace('\\', '/')}");
            initializeDatabase?.Invoke(_databasePath);
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            if (disposing)
            {
                Environment.SetEnvironmentVariable("DATABASE_URL", _originalDatabaseUrl);
                SqliteConnection.ClearAllPools();
                if (File.Exists(_databasePath))
                {
                    File.Delete(_databasePath);
                }
            }
        }
    }

    private sealed record AuthData(
        [property: System.Text.Json.Serialization.JsonPropertyName("access_token")] string AccessToken,
        UserData User);
    private sealed record UserData(int Id, string Email);
    private sealed record ProjectData(int Id, string Name, JsonElement Scene);
}
