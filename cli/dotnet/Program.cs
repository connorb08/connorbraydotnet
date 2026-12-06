using System.CommandLine;
using Cli.Commands;
using Cli.Commands.Dashboard;
using Cli.Commands.Info;
using Cli.Commands.Tui;
using Cli.Tui;
using Cli.Views;
using Microsoft.Extensions.DependencyInjection;
using Spectre.Console;

RootCommand? rootCommand = null;

var services = new ServiceCollection();
services.AddSingleton<IAnsiConsole>(AnsiConsole.Console);
services.AddSingleton<ITuiLauncher, TuiLauncher>();
services.AddSingleton<LauncherSelection>();

// TUI views
services.AddTransient<CommandLauncherView>();
services.AddTransient<DashboardView>();

// Subcommands
services.AddSingleton<RuntimeCommand>();
services.AddSingleton<EnvCommand>();

// Command topics
services.AddSingleton<ICommandTopic, InfoCommandTopic>();
services.AddSingleton<ICommandTopic, DashboardCommandTopic>();
services.AddSingleton<ICommandTopic>(sp => new TuiCommandTopic(
    sp.GetRequiredService<ITuiLauncher>(),
    sp.GetRequiredService<LauncherSelection>(),
    (cmdArgs, ct) => rootCommand!.Parse(cmdArgs).InvokeAsync(cancellationToken: ct)
));

using var provider = services.BuildServiceProvider();
var console = provider.GetRequiredService<IAnsiConsole>();
var topics = provider.GetServices<ICommandTopic>().ToList();

rootCommand = new RootCommand("Interactive CLI & TUI");
foreach (var topic in topics)
{
    rootCommand.Subcommands.Add(topic.Build());
}

// Default (no args): show topics with color via Spectre.Console
rootCommand.SetAction(_ =>
{
    console.Write(
        new Panel(
            "[bold cyan1]cli[/] [grey70]—[/] [mediumpurple1]Interactive CLI & TUI[/]\n" +
            "[grey70]Run[/] [bold springgreen2]cli tui[/] [grey70]for the interactive launcher, or[/] [bold gold1]cli <topic>[/] [grey70]directly.[/]"
        )
            .Border(BoxBorder.Rounded)
            .BorderColor(Color.Cyan1)
    );

    var table = new Table()
        .Border(TableBorder.Rounded)
        .BorderColor(Color.MediumPurple1)
        .AddColumn(new TableColumn("[bold cyan1]Topic[/]"))
        .AddColumn(new TableColumn("[bold gold1]Mode[/]"))
        .AddColumn(new TableColumn("[bold white]Description[/]"));

    foreach (var topic in topics.OrderBy(t => t.Name, StringComparer.OrdinalIgnoreCase))
    {
        var mode = topic.IsTui ? "[bold springgreen2]TUI[/]" : "[bold deepskyblue1]CLI[/]";
        table.AddRow(
            $"[bold cyan1]{Markup.Escape(topic.Name)}[/]",
            mode,
            $"[grey85]{Markup.Escape(topic.Description)}[/]"
        );
    }

    console.Write(table);
    console.MarkupLine("[grey70]Run[/] [bold white]cli <topic> --help[/] [grey70]to see subcommands and options.[/]");
    return 0;
});

return await rootCommand.Parse(args).InvokeAsync().ConfigureAwait(false);
