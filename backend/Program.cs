using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.Sqlite;
using Petryankin.Api.Data;
using Petryankin.Api.Models;
using Petryankin.Api.Services;

if (args.Length > 0 && args[0] == "--backup-db")
{
    if (args.Length != 3)
    {
        throw new ArgumentException("Usage: --backup-db <source-db> <destination-db>");
    }

    BackupDatabase(args[1], args[2]);
    return;
}

var builder = WebApplication.CreateBuilder(args);
var databaseUrl = builder.Configuration["DATABASE_URL"];
var connectionString = DatabaseConnection.Resolve(databaseUrl, builder.Environment.ContentRootPath);

builder.Services.AddDbContext<AppDbContext>(options => options.UseSqlite(connectionString));
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    options.SerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
});
builder.Services.AddCors(options =>
{
    var origins = (builder.Configuration["ALLOWED_ORIGINS"]
        ?? "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173")
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    options.AddDefaultPolicy(policy => policy
        .WithOrigins(origins)
        .AllowAnyHeader()
        .AllowAnyMethod());
});
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var app = builder.Build();
using (var scope = app.Services.CreateScope())
{
    var database = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    database.Database.EnsureCreated();
}

app.UseCors();
app.UseSwagger();
app.UseSwaggerUI(options => options.RoutePrefix = "docs");
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
MapAuthRoutes(app, "/auth");
MapAuthRoutes(app, "/api/auth");
MapProjectRoutes(app, "/projects");
MapProjectRoutes(app, "/api/projects");

app.Run();

static void MapAuthRoutes(WebApplication app, string prefix)
{
    app.MapPost($"{prefix}/register", Register).Produces<AuthResponse>(201);
    app.MapPost($"{prefix}/login", Login).Produces<AuthResponse>();
    app.MapGet($"{prefix}/me", GetProfile).Produces<UserResponse>();
    app.MapPost($"{prefix}/logout", Logout);
}

static void MapProjectRoutes(WebApplication app, string prefix)
{
    app.MapGet(prefix, GetProjects).Produces<List<ProjectResponse>>();
    app.MapPost(prefix, CreateProject).Produces<ProjectResponse>(201);
    app.MapGet($"{prefix}/{{projectId:int}}", GetProject).Produces<ProjectResponse>();
    app.MapPut($"{prefix}/{{projectId:int}}", UpdateProject).Produces<ProjectResponse>();
    app.MapDelete($"{prefix}/{{projectId:int}}", DeleteProject);
}

static async Task<IResult> Register(CredentialsRequest request, AppDbContext database)
{
    var credentialsError = ValidateCredentials(request, out var email);
    if (credentialsError is not null)
    {
        return ApiResults.Error(422, credentialsError);
    }

    if (await database.Users.AnyAsync(user => user.Email == email))
    {
        return ApiResults.Error(409, "Аккаунт с таким email уже существует");
    }

    var user = new User
    {
        Email = email,
        PasswordHash = PasswordService.Hash(request.Password!),
        CreatedAt = DateTime.UtcNow
    };
    database.Users.Add(user);
    try
    {
        await database.SaveChangesAsync();
    }
    catch (DbUpdateException exception) when (exception.InnerException?.Message.Contains("UNIQUE", StringComparison.OrdinalIgnoreCase) == true)
    {
        return ApiResults.Error(409, "Аккаунт с таким email уже существует");
    }

    return Results.Json(await CreateAuthResponse(database, user), statusCode: StatusCodes.Status201Created);
}

static async Task<IResult> Login(CredentialsRequest request, AppDbContext database)
{
    var credentialsError = ValidateCredentials(request, out var email);
    if (credentialsError is not null)
    {
        return ApiResults.Error(422, credentialsError);
    }

    var user = await database.Users.SingleOrDefaultAsync(candidate => candidate.Email == email);
    if (user is null || !PasswordService.Verify(request.Password!, user.PasswordHash))
    {
        return ApiResults.Error(401, "Неверный email или пароль");
    }

    return Results.Ok(await CreateAuthResponse(database, user));
}

static async Task<IResult> GetProfile(HttpContext context, AppDbContext database)
{
    var (user, error) = await AuthHelpers.ResolveUser(context, database);
    return error ?? Results.Ok(new UserResponse { Id = user!.Id, Email = user.Email });
}

static async Task<IResult> Logout(HttpContext context, AppDbContext database)
{
    var token = AuthHelpers.ReadBearerToken(context);
    if (token is not null)
    {
        var tokenHash = PasswordService.HashToken(token);
        var session = await database.AuthSessions.FindAsync(tokenHash);
        if (session is not null)
        {
            database.AuthSessions.Remove(session);
            await database.SaveChangesAsync();
        }
    }

    return Results.Ok(new { logged_out = true });
}

static async Task<IResult> GetProjects(HttpContext context, AppDbContext database)
{
    var (user, error) = await AuthHelpers.ResolveUser(context, database);
    if (error is not null)
    {
        return error;
    }

    var projects = await database.Projects
        .Where(project => project.OwnerId == user!.Id)
        .OrderByDescending(project => project.CreatedAt)
        .ToListAsync();
    return Results.Ok(projects.Select(ToResponse).ToList());
}

static async Task<IResult> GetProject(int projectId, HttpContext context, AppDbContext database)
{
    var (user, error) = await AuthHelpers.ResolveUser(context, database);
    if (error is not null)
    {
        return error;
    }

    var project = await database.Projects.FirstOrDefaultAsync(
        candidate => candidate.Id == projectId && candidate.OwnerId == user!.Id);
    return project is null
        ? ApiResults.Error(404, "Проект не найден")
        : Results.Ok(ToResponse(project));
}

static async Task<IResult> CreateProject(ProjectCreateRequest request, HttpContext context, AppDbContext database)
{
    var (user, error) = await AuthHelpers.ResolveUser(context, database);
    if (error is not null)
    {
        return error;
    }

    var validationError = ApiValidation.ValidateProject(request.Name, request.Location, request.Status, request.Description, request.Scene);
    if (validationError is not null)
    {
        return ApiResults.Error(422, validationError);
    }

    var project = new Project
    {
        Name = request.Name!.Trim(),
        Location = request.Location!.Trim(),
        Status = string.IsNullOrWhiteSpace(request.Status) ? "Планирование" : request.Status.Trim(),
        Description = request.Description?.Trim() ?? "",
        OwnerId = user!.Id,
        CreatedAt = DateTime.UtcNow,
        SceneJson = JsonSerializer.Serialize(request.Scene)
    };
    database.Projects.Add(project);
    await database.SaveChangesAsync();
    return Results.Json(ToResponse(project), statusCode: StatusCodes.Status201Created);
}

static async Task<IResult> UpdateProject(int projectId, ProjectUpdateRequest request, HttpContext context, AppDbContext database)
{
    var (user, error) = await AuthHelpers.ResolveUser(context, database);
    if (error is not null)
    {
        return error;
    }

    var project = await database.Projects.FirstOrDefaultAsync(
        candidate => candidate.Id == projectId && candidate.OwnerId == user!.Id);
    if (project is null)
    {
        return ApiResults.Error(404, "Проект не найден");
    }

    if (request.Name is not null && (request.Name.Trim().Length < 2 || request.Name.Length > 200))
    {
        return ApiResults.Error(422, "Название должно содержать от 2 до 200 символов");
    }
    if (request.Location is not null && (request.Location.Trim().Length < 2 || request.Location.Length > 255))
    {
        return ApiResults.Error(422, "Местоположение должно содержать от 2 до 255 символов");
    }
    if (request.Status?.Length > 50)
    {
        return ApiResults.Error(422, "Статус не может быть длиннее 50 символов");
    }
    if (request.Description?.Length > 2000)
    {
        return ApiResults.Error(422, "Описание не может быть длиннее 2000 символов");
    }
    if (request.Scene is not null && ApiValidation.ValidateScene(request.Scene) is { } sceneError)
    {
        return ApiResults.Error(422, sceneError);
    }

    var changed = false;
    if (request.Name is not null) { project.Name = request.Name.Trim(); changed = true; }
    if (request.Location is not null) { project.Location = request.Location.Trim(); changed = true; }
    if (request.Status is not null) { project.Status = request.Status.Trim(); changed = true; }
    if (request.Description is not null) { project.Description = request.Description.Trim(); changed = true; }
    if (request.Scene is not null) { project.SceneJson = JsonSerializer.Serialize(request.Scene); changed = true; }

    if (!changed)
    {
        return ApiResults.Error(400, "Нет данных для обновления");
    }

    await database.SaveChangesAsync();
    return Results.Ok(ToResponse(project));
}

static async Task<IResult> DeleteProject(int projectId, HttpContext context, AppDbContext database)
{
    var (user, error) = await AuthHelpers.ResolveUser(context, database);
    if (error is not null)
    {
        return error;
    }

    var project = await database.Projects.FirstOrDefaultAsync(
        candidate => candidate.Id == projectId && candidate.OwnerId == user!.Id);
    if (project is null)
    {
        return ApiResults.Error(404, "Проект не найден");
    }

    database.Projects.Remove(project);
    await database.SaveChangesAsync();
    return Results.Ok(new { deleted = true, id = projectId });
}

static string? ValidateCredentials(CredentialsRequest request, out string email, bool requirePasswordLength = true)
{
    email = (request.Email ?? "").Trim().ToLowerInvariant();
    if (email.Length is < 3 or > 320 || !ApiValidation.EmailRegex.IsMatch(email))
    {
        return "Укажите корректный email";
    }
    if (request.Password is null || request.Password.Length > 128
        || (requirePasswordLength && request.Password.Length < 8))
    {
        return requirePasswordLength
            ? "Пароль должен содержать от 8 до 128 символов"
            : "Пароль не может быть длиннее 128 символов";
    }

    return null;
}

static async Task<AuthResponse> CreateAuthResponse(AppDbContext database, User user)
{
    var token = PasswordService.CreateToken();
    database.AuthSessions.Add(new AuthSession
    {
        TokenHash = PasswordService.HashToken(token),
        UserId = user.Id,
        ExpiresAt = DateTime.UtcNow.AddDays(30)
    });
    await database.SaveChangesAsync();
    return new AuthResponse
    {
        AccessToken = token,
        User = new UserResponse { Id = user.Id, Email = user.Email }
    };
}

static ProjectResponse ToResponse(Project project) => new()
{
    Id = project.Id,
    Name = project.Name,
    Location = project.Location,
    Status = project.Status,
    Description = project.Description ?? "",
    Scene = JsonSerializer.Deserialize<ProjectScene>(project.SceneJson) ?? new ProjectScene()
};

static void BackupDatabase(string sourcePath, string destinationPath)
{
    using var source = new SqliteConnection(new SqliteConnectionStringBuilder
    {
        DataSource = Path.GetFullPath(sourcePath),
        Mode = SqliteOpenMode.ReadOnly
    }.ToString());
    using var destination = new SqliteConnection(new SqliteConnectionStringBuilder
    {
        DataSource = Path.GetFullPath(destinationPath),
        Mode = SqliteOpenMode.ReadWriteCreate
    }.ToString());
    source.Open();
    destination.Open();
    source.BackupDatabase(destination);
}

public partial class Program { }
