using System.Text.RegularExpressions;
using Petryankin.Api.Models;

namespace Petryankin.Api.Services;

public static class ApiResults
{
    public static IResult Error(int statusCode, string detail) =>
        Results.Json(new { detail }, statusCode: statusCode);
}

public static partial class ApiValidation
{
    public static readonly Regex EmailRegex = EmailPattern();

    public static string? ValidateProject(
        string? name,
        string? location,
        string? status,
        string? description,
        ProjectScene? scene)
    {
        if (name is null || name.Trim().Length < 2 || name.Length > 200)
            return "Название должно содержать от 2 до 200 символов";
        if (location is null || location.Trim().Length < 2 || location.Length > 255)
            return "Местоположение должно содержать от 2 до 255 символов";
        if (status?.Length > 50)
            return "Статус не может быть длиннее 50 символов";
        if (description?.Length > 2000)
            return "Описание не может быть длиннее 2000 символов";

        return ValidateScene(scene);
    }

    public static string? ValidateScene(ProjectScene? scene)
    {
        if (scene is null)
            return "Схема проекта не может быть null";
        if (scene.Polygon.Count > 100 || scene.Buildings.Count > 50)
            return "Слишком много точек или зданий в схеме";
        if (scene.Polygon.Count is > 0 and < 3)
            return "Полигон должен содержать минимум 3 точки";
        if (scene.Polygon.Any(point => !InRange(point.X, -250, 250) || !InRange(point.Z, -250, 250)))
            return "Координаты полигона выходят за допустимые пределы";

        foreach (var building in scene.Buildings)
        {
            if (building.Type is not ("RESIDENTIAL" or "SKYSCRAPER" or "COMMERCIAL" or "HOUSE"))
                return "Некорректный тип здания";
            if (!InRange(building.Position.X, -250, 250)
                || !InRange(building.Position.Y, -100, 500)
                || !InRange(building.Position.Z, -250, 250))
                return "Координаты здания выходят за допустимые пределы";
            if (building.TotalFloors is < 1 or > 100
                || building.Floors.Count > 100
                || building.TotalFloors != building.Floors.Count)
                return "Количество этажей не совпадает с параметром totalFloors";
            if (!InRange(building.BaseWidth, 5, 100) || !InRange(building.BaseDepth, 5, 100))
                return "Размер здания выходит за допустимые пределы";
            if (building.RoofType is not ("FLAT" or "SLOPED") || !InRange(building.RotationY, -6.3, 6.3))
                return "Некорректные параметры крыши или поворота здания";

            foreach (var floor in building.Floors)
            {
                if (!InRange(floor.Height, 2.5, 5)
                    || floor.GeometryType is not ("RECTANGULAR" or "CIRCULAR")
                    || floor.Material is not ("CONCRETE" or "GLASS" or "BRICK" or "STEEL" or "WOOD" or "MARBLE" or "GRANITE")
                    || floor.WindowType is not ("OFFICE" or "RESIDENTIAL" or "PANORAMIC" or "SMALL" or "NONE"))
                    return "Некорректные параметры этажа";
            }
        }

        return null;
    }

    private static bool InRange(double value, double min, double max) =>
        double.IsFinite(value) && value >= min && value <= max;

    [GeneratedRegex(@"^[^@\s]+@[^@\s]+\.[^@\s]+$", RegexOptions.CultureInvariant)]
    private static partial Regex EmailPattern();
}
