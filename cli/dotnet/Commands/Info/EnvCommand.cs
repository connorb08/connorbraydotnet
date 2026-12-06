using System.Collections;
using System.CommandLine;
using Spectre.Console;

namespace Cli.Commands.Info;

internal sealed class EnvCommand(IAnsiConsole console)
{
    public const string CommandName = "env";
    public const string CommandDescription = "List environment variables";

    public Command Build()
    {
        var command = new Command(CommandName, CommandDescription);
        var filterOption = new Option<string?>("--filter", "-f")
        {
            Description = "Only show variables containing this substring (case-insensitive)",
        };
        command.Options.Add(filterOption);

        command.SetAction(parseResult => Execute(parseResult.GetValue(filterOption)));

        return command;
    }

    public int Execute(string? filter = null, IAnsiConsole? targetConsole = null)
    {
        var output = targetConsole ?? console;
        var table = new Table()
            .Border(TableBorder.Rounded)
            .BorderColor(Color.MediumPurple1)
            .AddColumn(new TableColumn("[bold cyan]Variable[/]"))
            .AddColumn(new TableColumn("[bold springgreen2]Value[/]"));

        var entries = Environment.GetEnvironmentVariables()
            .Cast<DictionaryEntry>()
            .Select(e => (Key: e.Key?.ToString() ?? string.Empty, Value: e.Value?.ToString() ?? string.Empty))
            .Where(e => string.IsNullOrEmpty(filter) || e.Key.Contains(filter, StringComparison.OrdinalIgnoreCase))
            .OrderBy(e => e.Key, StringComparer.OrdinalIgnoreCase);

        foreach (var (key, value) in entries)
        {
            table.AddRow($"[cyan1]{Markup.Escape(key)}[/]", $"[grey85]{Markup.Escape(value)}[/]");
        }

        output.Write(table);
        return 0;
    }
}
