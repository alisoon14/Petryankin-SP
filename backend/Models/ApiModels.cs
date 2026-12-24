using System.Text.Json.Serialization;

namespace Petryankin.Api.Models;

public sealed class CredentialsRequest
{
    public string? Email { get; init; }
    public string? Password { get; init; }
}

public sealed class ProjectCreateRequest
{
    public string? Name { get; init; }
    public string? Location { get; init; }
    public string? Status { get; init; } = "Планирование";
    public string? Description { get; init; } = "";
    public ProjectScene Scene { get; init; } = new();
}

public sealed class ProjectUpdateRequest
{
    public string? Name { get; init; }
    public string? Location { get; init; }
    public string? Status { get; init; }
    public string? Description { get; init; }
    public ProjectScene? Scene { get; init; }
}

public sealed class ProjectResponse
{
    public int Id { get; init; }
    public string Name { get; init; } = "";
    public string Location { get; init; } = "";
    public string Status { get; init; } = "";
    public string Description { get; init; } = "";
    public ProjectScene Scene { get; init; } = new();
}

public sealed class AuthResponse
{
    [JsonPropertyName("access_token")]
    public string AccessToken { get; init; } = "";

    [JsonPropertyName("token_type")]
    public string TokenType { get; init; } = "bearer";

    public UserResponse User { get; init; } = new();
}

public sealed class UserResponse
{
    public int Id { get; init; }
    public string Email { get; init; } = "";
}

public sealed class ProjectScene
{
    public List<ScenePoint> Polygon { get; init; } = [];
    public List<BuildingData> Buildings { get; init; } = [];
}

public sealed class ScenePoint
{
    public double X { get; init; }
    public double Z { get; init; }
}

public sealed class BuildingPosition
{
    public double X { get; init; }
    public double Y { get; init; }
    public double Z { get; init; }
}

public sealed class FloorData
{
    public double Height { get; init; }
    public string GeometryType { get; init; } = "";
    public string Material { get; init; } = "";
    public string WindowType { get; init; } = "";
    public bool HasBalcony { get; init; }
}

public sealed class BuildingData
{
    public string Type { get; init; } = "";
    public BuildingPosition Position { get; init; } = new();
    public int TotalFloors { get; init; }
    public double BaseWidth { get; init; }
    public double BaseDepth { get; init; }
    public string RoofType { get; init; } = "";
    public double RotationY { get; init; }
    public List<FloorData> Floors { get; init; } = [];
}
