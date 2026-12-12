using System.Text.Json;
using System.Text.Json.Serialization;

namespace DeskrawlLab.App.Models;

public static class Json
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNameCaseInsensitive = true,
        NumberHandling = JsonNumberHandling.AllowReadingFromString
    };

    public static T? To<T>(JsonElement el) => el.ValueKind == JsonValueKind.Undefined ? default : el.Deserialize<T>(Options);
}
