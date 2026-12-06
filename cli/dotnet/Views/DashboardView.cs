using System.Runtime.InteropServices;
using Cli.Components;
using Cli.Tui;
using Terminal.Gui.ViewBase;
using Terminal.Gui.Views;

namespace Cli.Views;

internal sealed class DashboardView : Window
{
    public DashboardView()
    {
        Title = "System Dashboard";
        SetScheme(TuiTheme.Window);

        var runtimePanel = new DetailPanel("Runtime")
        {
            X = 0,
            Y = 0,
            Width = Dim.Percent(50),
            Height = Dim.Fill(1),
            BodyText =
                $"Framework:    {RuntimeInformation.FrameworkDescription}\n" +
                $"OS:           {RuntimeInformation.OSDescription}\n" +
                $"Architecture: {RuntimeInformation.ProcessArchitecture}\n" +
                $"Process ID:   {Environment.ProcessId}",
        };

        var envPanel = new DetailPanel("Environment")
        {
            X = Pos.Right(runtimePanel),
            Y = 0,
            Width = Dim.Fill(),
            Height = Dim.Fill(1),
            BodyText =
                $"Machine:      {Environment.MachineName}\n" +
                $"User:         {Environment.UserName}\n" +
                $"CPUs:         {Environment.ProcessorCount}\n" +
                $"Directory:    {Environment.CurrentDirectory}",
        };

        var hints = new KeyHintsBar(("Esc", "Back / Quit"));

        Add(runtimePanel, envPanel, hints);
    }
}
