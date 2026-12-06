using System.CommandLine;
using System.Runtime.InteropServices;
using Spectre.Console;

namespace Cli.Commands.Info;

internal sealed class RuntimeCommand(IAnsiConsole console)
{
    public const string CommandName = "runtime";
    public const string CommandDescription = "Show runtime, OS, and machine information";

    public Command Build()
    {
        var command = new Command(CommandName, CommandDescription);
        command.SetAction(_ => Execute());
        return command;
    }

    public int Execute(IAnsiConsole? targetConsole = null)
    {
        var output = targetConsole ?? console;
        var table = new Table()
            .Border(TableBorder.Rounded)
            .BorderColor(Color.Cyan1)
            .AddColumn(new TableColumn("[bold cyan1]Property[/]"))
            .AddColumn(new TableColumn("[bold gold1]Value[/]"));

        table.AddRow("[cyan1]Runtime[/]", $"[springgreen2]{Markup.Escape(RuntimeInformation.FrameworkDescription)}[/]");
        table.AddRow("[cyan1]OS[/]", $"[white]{Markup.Escape(RuntimeInformation.OSDescription)}[/]");
        table.AddRow("[cyan1]Architecture[/]", $"[mediumpurple1]{RuntimeInformation.ProcessArchitecture}[/]");
        table.AddRow("[cyan1]Machine[/]", $"[gold1]{Markup.Escape(Environment.MachineName)}[/]");
        table.AddRow("[cyan1]User[/]", $"[deepskyblue1]{Markup.Escape(Environment.UserName)}[/]");

        output.Write(table);
        return 0;
    }
}
