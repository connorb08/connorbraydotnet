using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Spectre.Console;
using Terminal.Gui.App;
using Terminal.Gui.Views;

namespace Cli.Tui;

internal sealed class TuiHostedService<TWindow>(
    IServiceProvider services,
    IHostApplicationLifetime lifetime,
    IAnsiConsole console
) : IHostedService, IDisposable
    where TWindow : Window
{
    private readonly TaskCompletionSource _completed = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private IApplication? _app;
    private Exception? _exception;
    private Thread? _uiThread;
    private int _disposed;

    public int ExitCode { get; private set; }

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _uiThread = new Thread(RunUiLoop)
        {
            Name = "TerminalGui",
            IsBackground = false,
        };
        _uiThread.Start();
        return Task.CompletedTask;
    }

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        try
        {
            _app?.RequestStop();
        }
        catch
        {
            // Ignore shutdown races if the application already exited.
        }

        await _completed.Task.WaitAsync(cancellationToken).ConfigureAwait(false);
        CleanupTerminal();

        if (_exception is not null)
        {
            console.MarkupLineInterpolated($"[bold red]{_exception.GetType().FullName}:[/] {_exception.Message}");
            if (!string.IsNullOrWhiteSpace(_exception.StackTrace))
            {
                console.WriteLine(_exception.StackTrace);
            }

            ExitCode = 1;
        }
    }

    public void Dispose()
    {
        CleanupTerminal();
    }

    private void RunUiLoop()
    {
        try
        {
            _app = Application.Create();
            _app.Init();

            using var scope = services.CreateScope();
            using var window = scope.ServiceProvider.GetRequiredService<TWindow>();
            _app.Run(window);
        }
        catch (Exception ex)
        {
            _exception = ex;
        }
        finally
        {
            CleanupTerminal();
            _completed.TrySetResult();
            lifetime.StopApplication();
        }
    }

    private void CleanupTerminal()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        try
        {
            _app?.Dispose();
        }
        finally
        {
            _app = null;
            TerminalCleanup.DrainStdin();
        }
    }
}

internal sealed class TuiLauncher(IServiceProvider rootServices, IAnsiConsole console) : ITuiLauncher
{
    public async Task<int> RunAsync<TWindow>(CancellationToken cancellationToken = default)
        where TWindow : Window
    {
        var builder = Host.CreateApplicationBuilder();
        builder.Logging.ClearProviders();

        builder.Services.AddSingleton(console);
        builder.Services.AddSingleton(sp => new TuiHostedService<TWindow>(
            rootServices,
            sp.GetRequiredService<IHostApplicationLifetime>(),
            console
        ));
        builder.Services.AddHostedService(sp => sp.GetRequiredService<TuiHostedService<TWindow>>());

        using var host = builder.Build();
        var service = host.Services.GetRequiredService<TuiHostedService<TWindow>>();
        await host.RunAsync(cancellationToken).ConfigureAwait(false);
        return service.ExitCode;
    }
}
