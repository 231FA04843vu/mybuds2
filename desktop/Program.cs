using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MyBuds2Desktop;

static class NativeBt
{
    public const ushort AF_BTH = 32;
    public const int SOCK_STREAM = 1;
    public const int BTHPROTO_RFCOMM = 3;
    public static readonly IntPtr INVALID_SOCKET = new(-1);

    [StructLayout(LayoutKind.Sequential)]
    public struct SYSTEMTIME
    {
        public ushort wYear, wMonth, wDayOfWeek, wDay, wHour, wMinute, wSecond, wMilliseconds;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct BLUETOOTH_DEVICE_SEARCH_PARAMS
    {
        public uint dwSize;
        public int fReturnAuthenticated;
        public int fReturnRemembered;
        public int fReturnUnknown;
        public int fReturnConnected;
        public int fIssueInquiry;
        public byte cTimeoutMultiplier;
        public IntPtr hRadio;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct BLUETOOTH_DEVICE_INFO
    {
        public uint dwSize;
        public ulong Address;
        public uint ulClassofDevice;
        public int fConnected;
        public int fRemembered;
        public int fAuthenticated;
        public SYSTEMTIME stLastSeen;
        public SYSTEMTIME stLastUsed;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 248)]
        public string szName;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct BLUETOOTH_FIND_RADIO_PARAMS
    {
        public uint dwSize;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    public struct SOCKADDR_BTH
    {
        public ushort addressFamily;
        public ulong btAddr;
        public Guid serviceClassId;
        public uint port;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct WSADATA
    {
        public ushort wVersion;
        public ushort wHighVersion;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 257)]
        public byte[] szDescription;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 129)]
        public byte[] szSystemStatus;
        public ushort iMaxSockets;
        public ushort iMaxUdpDg;
        public IntPtr lpVendorInfo;
    }

    public const uint BLUETOOTH_SERVICE_ENABLE = 0x01;
    public static readonly Guid UUID_AUDIO_SINK = new("0000110b-0000-1000-8000-00805f9b34fb");
    public static readonly Guid UUID_HANDSFREE = new("0000111e-0000-1000-8000-00805f9b34fb");

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr hObject);

    [DllImport("bthprops.cpl", SetLastError = true)]
    public static extern IntPtr BluetoothFindFirstRadio(ref BLUETOOTH_FIND_RADIO_PARAMS pbtfrp, out IntPtr phRadio);

    [DllImport("bthprops.cpl", SetLastError = true)]
    public static extern bool BluetoothFindRadioClose(IntPtr hFind);

    [DllImport("bthprops.cpl", SetLastError = true)]
    public static extern uint BluetoothSetServiceState(IntPtr hRadio, ref BLUETOOTH_DEVICE_INFO pbtdi, ref Guid pGuidService, uint dwServiceFlags);

    [DllImport("bthprops.cpl", SetLastError = true)]
    public static extern uint BluetoothAuthenticateDeviceEx(IntPtr hwndParentIn, IntPtr hRadioIn, ref BLUETOOTH_DEVICE_INFO pbtdiInout, IntPtr pbtOobData, int authenticationRequirement);

    [DllImport("bthprops.cpl", SetLastError = true)]
    public static extern IntPtr BluetoothFindFirstDevice(ref BLUETOOTH_DEVICE_SEARCH_PARAMS pbtsp, ref BLUETOOTH_DEVICE_INFO pbtdi);

    [DllImport("bthprops.cpl", SetLastError = true)]
    public static extern bool BluetoothFindNextDevice(IntPtr hFind, ref BLUETOOTH_DEVICE_INFO pbtdi);

    [DllImport("bthprops.cpl", SetLastError = true)]
    public static extern bool BluetoothFindDeviceClose(IntPtr hFind);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern int WSAStartup(ushort wVersionRequested, out WSADATA lpWSAData);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern IntPtr socket(int af, int type, int protocol);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern int connect(IntPtr s, ref SOCKADDR_BTH name, int namelen);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern int send(IntPtr s, byte[] buf, int len, int flags);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern int recv(IntPtr s, byte[] buf, int len, int flags);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern int shutdown(IntPtr s, int how);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern int setsockopt(IntPtr s, int level, int optname, ref int optval, int optlen);

    [DllImport("ws2_32.dll", SetLastError = true)]
    public static extern int closesocket(IntPtr s);

    [DllImport("ws2_32.dll")]
    public static extern int WSAGetLastError();

    public static string FormatMac(ulong addr)
    {
        var b = BitConverter.GetBytes(addr);
        return $"{b[5]:X2}:{b[4]:X2}:{b[3]:X2}:{b[2]:X2}:{b[1]:X2}:{b[0]:X2}";
    }

    public static ulong ParseMac(string mac)
    {
        var hex = new string(mac.Where(Uri.IsHexDigit).ToArray());
        if (hex.Length != 12) throw new ArgumentException("Invalid MAC address.");
        return Convert.ToUInt64(hex, 16);
    }

    public static bool IsRadioOn()
    {
        var rp = new BLUETOOTH_FIND_RADIO_PARAMS { dwSize = (uint)Marshal.SizeOf<BLUETOOTH_FIND_RADIO_PARAMS>() };
        IntPtr hFind = BluetoothFindFirstRadio(ref rp, out IntPtr hRadio);
        if (hFind == IntPtr.Zero) return false;
        try { return hRadio != IntPtr.Zero; }
        finally
        {
            if (hRadio != IntPtr.Zero) CloseHandle(hRadio);
            BluetoothFindRadioClose(hFind);
        }
    }

    public static bool SetRadioPower(bool turnOn, out string error)
    {
        error = "";
        try
        {
            string targetState = turnOn ? "On" : "Off";
            string script = $@"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
}})[0]
function Await-WinRT($op, $type) {{
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(8000) | Out-Null
  return $task.Result
}}
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
$radios = Await-WinRT ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$bt = $radios | Where-Object {{ $_.Kind -eq 'Bluetooth' }} | Select-Object -First 1
if (-not $bt) {{ Write-Output 'NO_RADIO'; exit 2 }}
if ($bt.State -eq '{targetState}') {{ Write-Output 'ALREADY_{targetState.ToUpper()}'; exit 0 }}
$res = Await-WinRT ($bt.SetStateAsync([Windows.Devices.Radios.RadioState]::{targetState})) ([Windows.Devices.Radios.RadioAccessStatus])
Write-Output ('RESULT=' + $res)
if ($res -ne 'Allowed') {{ exit 3 }}
";
            var encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
            var psi = new ProcessStartInfo("powershell.exe", $"-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand {encoded}")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            using var proc = Process.Start(psi);
            if (proc == null) { error = "Failed to start PowerShell."; return false; }
            string stdout = proc.StandardOutput.ReadToEnd();
            string stderr = proc.StandardError.ReadToEnd();
            proc.WaitForExit(12000);
            if (proc.ExitCode == 0) return true;
            error = string.IsNullOrWhiteSpace(stderr) ? stdout.Trim() : stderr.Trim();
            return false;
        }
        catch (Exception ex) { error = ex.Message; return false; }
    }

    public static bool TryPairOrWakeDevice(ulong addr, bool isPaired, out string note)
    {
        note = "";
        var rp = new BLUETOOTH_FIND_RADIO_PARAMS { dwSize = (uint)Marshal.SizeOf<BLUETOOTH_FIND_RADIO_PARAMS>() };
        IntPtr hFind = BluetoothFindFirstRadio(ref rp, out IntPtr hRadio);
        if (hFind == IntPtr.Zero || hRadio == IntPtr.Zero)
        {
            if (hFind != IntPtr.Zero) BluetoothFindRadioClose(hFind);
            note = "Bluetooth radio handle unavailable.";
            return false;
        }
        try
        {
            var di = new BLUETOOTH_DEVICE_INFO { dwSize = (uint)Marshal.SizeOf<BLUETOOTH_DEVICE_INFO>(), Address = addr, szName = "" };
            if (!isPaired)
            {
                uint authRc = BluetoothAuthenticateDeviceEx(IntPtr.Zero, hRadio, ref di, IntPtr.Zero, 0);
                if (authRc != 0 && authRc != 259) { note = $"Pairing returned {authRc}."; return false; }
                Thread.Sleep(600);
            }
            Guid a2dp = UUID_AUDIO_SINK;
            Guid hfp = UUID_HANDSFREE;
            uint r1 = BluetoothSetServiceState(hRadio, ref di, ref a2dp, BLUETOOTH_SERVICE_ENABLE);
            uint r2 = BluetoothSetServiceState(hRadio, ref di, ref hfp, BLUETOOTH_SERVICE_ENABLE);
            note = $"AudioSink={r1}, Handsfree={r2}";
            return r1 == 0 || r2 == 0;
        }
        finally
        {
            CloseHandle(hRadio);
            BluetoothFindRadioClose(hFind);
        }
    }

    public static List<DeviceDto> ListPairedDevices() => FindDevices(false, false, 0);
    public static List<DeviceDto> ScanDevices(byte timeoutMultiplier = 4) => FindDevices(true, true, timeoutMultiplier);

    private static List<DeviceDto> FindDevices(bool issueInquiry, bool includeUnknown, byte timeoutMultiplier)
    {
        var byMac = new Dictionary<string, DeviceDto>(StringComparer.OrdinalIgnoreCase);
        var sp = new BLUETOOTH_DEVICE_SEARCH_PARAMS
        {
            dwSize = (uint)Marshal.SizeOf<BLUETOOTH_DEVICE_SEARCH_PARAMS>(),
            fReturnAuthenticated = 1,
            fReturnRemembered = 1,
            fReturnConnected = 1,
            fReturnUnknown = includeUnknown ? 1 : 0,
            fIssueInquiry = issueInquiry ? 1 : 0,
            cTimeoutMultiplier = timeoutMultiplier,
            hRadio = IntPtr.Zero
        };
        var di = new BLUETOOTH_DEVICE_INFO { dwSize = (uint)Marshal.SizeOf<BLUETOOTH_DEVICE_INFO>(), szName = "" };
        IntPtr hFind = BluetoothFindFirstDevice(ref sp, ref di);
        if (hFind == IntPtr.Zero) return new List<DeviceDto>();
        try
        {
            do
            {
                string mac = FormatMac(di.Address);
                string name = string.IsNullOrWhiteSpace(di.szName) ? mac : di.szName.Trim();
                bool isTarget =
                    (name.Contains("OnePlus", StringComparison.OrdinalIgnoreCase) && name.Contains("Buds", StringComparison.OrdinalIgnoreCase)) ||
                    name.Contains("Nord Buds", StringComparison.OrdinalIgnoreCase);
                if (!isTarget) continue;
                byMac[mac] = new DeviceDto(name, mac, di.fConnected != 0, di.fAuthenticated != 0 || di.fRemembered != 0, isTarget);
            }
            while (BluetoothFindNextDevice(hFind, ref di));
        }
        finally { BluetoothFindDeviceClose(hFind); }

        return byMac.Values
            .OrderByDescending(d => d.connected)
            .ThenByDescending(d => d.isTarget)
            .ThenByDescending(d => d.paired)
            .ThenBy(d => d.name, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }
}

record DeviceDto(string name, string mac, bool connected, bool paired, bool isTarget = false);
record LogDto(long id, string time, string dir, string message);

sealed class RfcommManager
{
    public static readonly (Guid uuid, string label)[] CandidateUuids =
    {
        (new Guid("00001107-d102-11e1-9b23-00025b00a5a5"), "OPOv1 Nord Buds 2 (1107)"),
        (new Guid("0000079a-d102-11e1-9b23-00025b00a5a5"), "OPOv1 Primary (079A)"),
        (new Guid("00001101-0000-1000-8000-00805f9b34fb"), "Standard SPP (1101)")
    };

    private static readonly byte[] HELLO_PKT = { 0xAA, 0x07, 0x00, 0x00, 0x00, 0x01, 0x23, 0x00, 0x00, 0x12 };
    private static readonly byte[] REGISTER_PKT = { 0xAA, 0x0C, 0x00, 0x00, 0x00, 0x85, 0x41, 0x05, 0x00, 0x00, 0xB5, 0x50, 0xA0, 0x69 };
    private static readonly byte[] BAT_QUERY_PKT = { 0xAA, 0x06, 0x00, 0x00, 0x06, 0x01, 0x02, 0x00 };

    private readonly object _lock = new();
    private IntPtr _sock = NativeBt.INVALID_SOCKET;
    private CancellationTokenSource? _rxCts;
    private long _logSeq;
    private bool _connecting;
    private bool _manualDisconnect;
    private int _quietFailCount;
    private readonly List<LogDto> _logs = new();
    private readonly ConcurrentQueue<string> _rxHex = new();

    public bool Connected { get; private set; }
    public bool Reconnecting { get; private set; }
    public string? DeviceName { get; private set; }
    public string? DeviceMac { get; private set; }
    public string? ActiveUuid { get; private set; }
    public int? ActiveChannel { get; private set; }

    public RfcommManager()
    {
        NativeBt.WSAStartup(0x0202, out _);
        AddLog("info", "MyBuds2 Windows Bluetooth bridge initialized.");
        Task.Run(AutoReconnectLoop);
    }

    private async Task AutoReconnectLoop()
    {
        while (true)
        {
            await Task.Delay(Connected ? 1500 : (_quietFailCount > 2 ? 3000 : 1200));
            if (_connecting) continue;
            try
            {
                bool radioOn = NativeBt.IsRadioOn();
                var devices = radioOn ? NativeBt.ListPairedDevices() : new List<DeviceDto>();
                var buds = devices.FirstOrDefault(d => d.connected && d.isTarget);

                // If Windows dropped the Bluetooth link or Bluetooth turned OFF, IMMEDIATELY release the old RFCOMM socket!
                if (Connected)
                {
                    if (!radioOn || buds == null)
                    {
                        AddLog("info", "Bluetooth link closed — releasing RFCOMM socket cleanly.");
                        _quietFailCount = 0;
                        Reconnecting = false;
                        DisconnectInternal(closeSocket: true);
                    }
                    continue;
                }

                if (_manualDisconnect) continue;
                if (buds != null)
                {
                    Reconnecting = true;
                    ConnectInternal(buds.mac, quiet: _quietFailCount > 0);
                }
                else
                {
                    _quietFailCount = 0;
                    Reconnecting = false;
                }
            }
            catch { }
        }
    }

    public void AddLog(string dir, string message)
    {
        lock (_lock)
        {
            var dto = new LogDto(++_logSeq, DateTime.Now.ToString("HH:mm:ss"), dir, message);
            _logs.Add(dto);
            if (_logs.Count > 250) _logs.RemoveAt(0);
        }
    }

    public object GetStatus(long sinceLogId, string[] lanUrls)
    {
        List<LogDto> newLogs;
        List<string> rx = new();
        while (_rxHex.TryDequeue(out var pkt)) rx.Add(pkt);
        lock (_lock) { newLogs = _logs.Where(l => l.id > sinceLogId).ToList(); }

        List<DeviceDto> devices;
        try { devices = NativeBt.ListPairedDevices(); }
        catch { devices = new(); }

        return new
        {
            bridge = true,
            btRadioOn = NativeBt.IsRadioOn(),
            connected = Connected,
            reconnecting = Reconnecting && !Connected && !_manualDisconnect,
            deviceName = DeviceName,
            mac = DeviceMac,
            uuid = ActiveUuid,
            channel = ActiveChannel,
            devices,
            lanUrls,
            logs = newLogs,
            rx
        };
    }

    public bool EnsureRadioOn(out bool turnedOn, out string error)
    {
        turnedOn = false;
        error = "";
        if (NativeBt.IsRadioOn()) return true;
        bool ok = NativeBt.SetRadioPower(true, out error);
        if (ok)
        {
            turnedOn = true;
            for (int i = 0; i < 12; i++) { if (NativeBt.IsRadioOn()) break; Thread.Sleep(250); }
            Thread.Sleep(400);
        }
        return ok;
    }

    public bool Connect(string? macInput)
    {
        _manualDisconnect = false;
        _quietFailCount = 0;
        EnsureRadioOn(out _, out _);
        // Wait briefly if a fast background probe is currently finishing
        for (int i = 0; i < 15 && _connecting; i++) Thread.Sleep(100);
        return ConnectInternal(macInput, quiet: false);
    }

    private bool ConnectInternal(string? macInput, bool quiet)
    {
        lock (_lock)
        {
            if (_connecting) return false;
            _connecting = true;
        }
        try
        {
            if (Connected) DisconnectInternal(closeSocket: true);
            Thread.Sleep(150);

            var devices = NativeBt.ListPairedDevices();
            DeviceDto? target = !string.IsNullOrWhiteSpace(macInput)
                ? devices.FirstOrDefault(d => d.mac.Equals(macInput.Replace("-", ":"), StringComparison.OrdinalIgnoreCase))
                    ?? new DeviceDto("Selected Device", macInput.Replace("-", ":").ToUpperInvariant(), false, false)
                : devices.FirstOrDefault(d => d.isTarget && d.connected) ?? devices.FirstOrDefault(d => d.isTarget);

            if (target == null) return false;

            ulong btAddr = NativeBt.ParseMac(target.mac);
            if (!quiet && !target.connected)
            {
                NativeBt.TryPairOrWakeDevice(btAddr, target.paired, out _);
                Thread.Sleep(900);
            }

            // Background quiet probe checks ONLY verified UUID 1107 so it never blocks manual Reconnect or spams the buds
            var uuidsToTry = quiet ? CandidateUuids.Take(1).ToArray() : CandidateUuids;
            foreach (var (uuid, label) in uuidsToTry)
            {
                var sock = NativeBt.socket(NativeBt.AF_BTH, NativeBt.SOCK_STREAM, NativeBt.BTHPROTO_RFCOMM);
                if (sock == NativeBt.INVALID_SOCKET) continue;
                int reuse = 1;
                NativeBt.setsockopt(sock, 0xFFFF, 0x0004, ref reuse, 4);
                var sa = new NativeBt.SOCKADDR_BTH { addressFamily = NativeBt.AF_BTH, btAddr = btAddr, serviceClassId = uuid, port = 0 };
                if (NativeBt.connect(sock, ref sa, Marshal.SizeOf<NativeBt.SOCKADDR_BTH>()) == 0)
                {
                    _quietFailCount = 0;
                    Reconnecting = false;
                    OnConnected(sock, target, uuid.ToString(), null, label);
                    return true;
                }
                NativeBt.closesocket(sock);
            }

            if (!quiet)
            {
                foreach (uint ch in new uint[] { 15, 16, 14, 12, 10, 6, 5 })
                {
                    var sock = NativeBt.socket(NativeBt.AF_BTH, NativeBt.SOCK_STREAM, NativeBt.BTHPROTO_RFCOMM);
                    if (sock == NativeBt.INVALID_SOCKET) continue;
                    var sa = new NativeBt.SOCKADDR_BTH { addressFamily = NativeBt.AF_BTH, btAddr = btAddr, serviceClassId = Guid.Empty, port = ch };
                    if (NativeBt.connect(sock, ref sa, Marshal.SizeOf<NativeBt.SOCKADDR_BTH>()) == 0)
                    {
                        _quietFailCount = 0;
                        Reconnecting = false;
                        OnConnected(sock, target, "direct-channel", (int)ch, $"RFCOMM channel {ch}");
                        return true;
                    }
                    NativeBt.closesocket(sock);
                }
            }

            _quietFailCount++;
            return false;
        }
        finally { lock (_lock) { _connecting = false; } }
    }

    private void OnConnected(IntPtr sock, DeviceDto target, string uuid, int? ch, string label)
    {
        while (_rxHex.TryDequeue(out _)) { }
        lock (_lock)
        {
            _sock = sock;
            Connected = true;
            DeviceName = target.name;
            DeviceMac = target.mac;
            ActiveUuid = uuid;
            ActiveChannel = ch;
            _rxCts = new CancellationTokenSource();
        }
        AddLog("info", $"Connected via {label} to \"{target.name}\" ({target.mac})!");
        var ct = _rxCts.Token;
        Task.Run(() => ReadLoop(sock, ct));
        Task.Run(async () =>
        {
            try
            {
                await Task.Delay(350, ct);
                SendRaw(HELLO_PKT, "HELLO");
                await Task.Delay(250, ct);
                SendRaw(REGISTER_PKT, "REGISTER");
                await Task.Delay(500, ct);
                SendRaw(BAT_QUERY_PKT, "BAT_QUERY");
                await Task.Delay(2500, ct);
                if (Connected) SendRaw(BAT_QUERY_PKT, "BAT_QUERY");
            }
            catch { }
        });
    }

    private bool SendRaw(byte[] bytes, string label)
    {
        IntPtr sock;
        lock (_lock) { if (!Connected || _sock == NativeBt.INVALID_SOCKET) return false; sock = _sock; }
        if (NativeBt.send(sock, bytes, bytes.Length, 0) <= 0)
        {
            DisconnectInternal(closeSocket: true);
            return false;
        }
        AddLog("tx", $"[{label}] {string.Join(" ", bytes.Select(b => b.ToString("X2")))}");
        return true;
    }

    private void ReadLoop(IntPtr sock, CancellationToken ct)
    {
        var buf = new byte[1024];
        while (!ct.IsCancellationRequested)
        {
            int n = NativeBt.recv(sock, buf, buf.Length, 0);
            if (n <= 0)
            {
                if (!ct.IsCancellationRequested) DisconnectInternal(closeSocket: true);
                break;
            }
            var hex = string.Join(" ", buf.AsSpan(0, n).ToArray().Select(b => b.ToString("X2")));
            _rxHex.Enqueue(hex);
            AddLog("rx", hex);
        }
    }

    public bool SendHex(string hex, string? label)
    {
        IntPtr sock;
        lock (_lock) { if (!Connected || _sock == NativeBt.INVALID_SOCKET) return false; sock = _sock; }
        var cleaned = new string(hex.Where(Uri.IsHexDigit).ToArray());
        if (cleaned.Length == 0 || cleaned.Length % 2 != 0) return false;
        var bytes = new byte[cleaned.Length / 2];
        for (int i = 0; i < bytes.Length; i++) bytes[i] = Convert.ToByte(cleaned.Substring(i * 2, 2), 16);
        if (NativeBt.send(sock, bytes, bytes.Length, 0) <= 0)
        {
            DisconnectInternal(closeSocket: true);
            return false;
        }
        AddLog("tx", $"{(string.IsNullOrWhiteSpace(label) ? "" : $"[{label}] ")}{string.Join(" ", bytes.Select(b => b.ToString("X2")))}");
        return true;
    }

    public void Disconnect()
    {
        _manualDisconnect = true;
        Reconnecting = false;
        DisconnectInternal(closeSocket: true);
    }

    private void DisconnectInternal(bool closeSocket)
    {
        IntPtr toClose;
        CancellationTokenSource? cts;
        lock (_lock)
        {
            toClose = _sock;
            _sock = NativeBt.INVALID_SOCKET;
            cts = _rxCts;
            _rxCts = null;
            Connected = false;
            ActiveUuid = null;
            ActiveChannel = null;
        }
        while (_rxHex.TryDequeue(out _)) { }
        try { cts?.Cancel(); } catch { }
        if (closeSocket && toClose != NativeBt.INVALID_SOCKET)
        {
            try { NativeBt.shutdown(toClose, 2); } catch { }
            try { NativeBt.closesocket(toClose); } catch { }
        }
        while (_rxHex.TryDequeue(out _)) { }
    }
}

sealed class MyBudsMainForm : Form
{
    private readonly WebView2 _webView;
    private readonly string _appUrl;
    private readonly RfcommManager _rfcomm;
    private readonly TcpListener _listener;
    private readonly CancellationTokenSource _cts = new();
    private readonly NotifyIcon _tray;
    private readonly EventWaitHandle _showEvent;

    public MyBudsMainForm(string webRoot, RfcommManager rfcomm, TcpListener listener, int port, string[] lanUrls, EventWaitHandle showEvent)
    {
        _rfcomm = rfcomm;
        _listener = listener;
        _appUrl = $"http://127.0.0.1:{port}/";
        _showEvent = showEvent;

        var iconPath = Path.Combine(webRoot, "assets", "mybuds2-logo.ico");
        Icon appIcon = File.Exists(iconPath)
            ? new Icon(iconPath)
            : (Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application);

        Text = "MyBuds2";
        Icon = appIcon;
        BackColor = Color.FromArgb(243, 244, 246);
        StartPosition = FormStartPosition.CenterScreen;
        Width = 1240;
        Height = 740;
        MinimumSize = new Size(860, 560);

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.FromArgb(243, 244, 246)
        };
        Controls.Add(_webView);
        Resize += (_, _) => UpdateZoomFactor();

        var menu = new ContextMenuStrip();
        menu.Items.Add("Open MyBuds2", null, (_, _) => BringToFrontSafe());
        menu.Items.Add("Connect Earbuds", null, (_, _) => _ = Task.Run(() => _rfcomm.Connect(null)));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit", null, (_, _) => Close());

        _tray = new NotifyIcon
        {
            Icon = appIcon,
            Text = "MyBuds2 — OnePlus Nord Buds 2",
            ContextMenuStrip = menu,
            Visible = true
        };
        _tray.DoubleClick += (_, _) => BringToFrontSafe();
        _tray.BalloonTipClicked += (_, _) => BringToFrontSafe();

        // Listen for second-instance activation signal
        _ = Task.Run(() =>
        {
            while (!_cts.IsCancellationRequested)
            {
                if (_showEvent.WaitOne(500))
                {
                    if (!IsDisposed && IsHandleCreated)
                        BeginInvoke((Action)BringToFrontSafe);
                }
            }
        });

        _ = Task.Run(() => ServeLoop(webRoot, lanUrls, _cts.Token));
        _ = Task.Run(() => { try { _rfcomm.Connect(null); } catch { } });

        Load += async (_, _) => await InitWebViewAsync();
        FormClosing += (_, _) => Cleanup();
    }

    private void BringToFrontSafe()
    {
        Show();
        if (WindowState == FormWindowState.Minimized)
            WindowState = FormWindowState.Normal;
        Activate();
    }

    private async Task InitWebViewAsync()
    {
        try
        {
            string userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MyBuds2",
                "WebView2");
            Directory.CreateDirectory(userDataDir);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await _webView.EnsureCoreWebView2Async(env);

            var settings = _webView.CoreWebView2.Settings;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = false;

            // Keep app 100% offline — allow only local loopback UI & API traffic
            _webView.CoreWebView2.NavigationStarting += (_, e) =>
            {
                if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var target))
                {
                    bool isLocal = target.Scheme == "http" &&
                                   (target.Host == "127.0.0.1" || target.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase));
                    if (!isLocal && !e.Uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase) && !e.Uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
                    {
                        e.Cancel = true;
                    }
                }
            };

            _webView.CoreWebView2.Navigate(_appUrl);
            UpdateZoomFactor();
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"MyBuds2 could not initialize the native window runtime.\n\n{ex.Message}",
                "MyBuds2",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            Close();
        }
    }

    private void UpdateZoomFactor()
    {
        try
        {
            if (_webView.CoreWebView2 == null || _webView.ClientSize.Width <= 0 || _webView.ClientSize.Height <= 0)
                return;

            double dpiScale = Math.Max(1.0, DeviceDpi / 96.0);
            double logicalW = _webView.ClientSize.Width / dpiScale;
            double logicalH = _webView.ClientSize.Height / dpiScale;

            // Keep the exact same desktop layout across min & max window sizes with zero scrollbars
            const double DesignWidth = 1220.0;
            const double DesignHeight = 700.0;
            double zoom = Math.Clamp(Math.Min(logicalW / DesignWidth, logicalH / DesignHeight), 0.55, 1.12);

            if (Math.Abs(_webView.ZoomFactor - zoom) > 0.005)
            {
                _webView.ZoomFactor = zoom;
            }
        }
        catch { }
    }

    private void Cleanup()
    {
        _cts.Cancel();
        try { _rfcomm.Disconnect(); } catch { }
        try { _listener.Stop(); } catch { }
        try { _tray.Visible = false; _tray.Dispose(); } catch { }
        try { _webView.Dispose(); } catch { }
    }

    private async Task ServeLoop(string webRoot, string[] lanUrls, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var client = await _listener.AcceptTcpClientAsync(ct);
                _ = Task.Run(() => HandleClient(client, webRoot, lanUrls));
            }
            catch { break; }
        }
    }

    private const string UpdateManifestUrl = "https://mybuds2.netlify.app/downloads/version.json";
    private const string AllowedDownloadPrefix = "https://mybuds2.netlify.app/";
    private static readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(6) };
    private string? _pendingInstallerUrl;
    private string? _pendingVersion;
    private string? _notifiedUpdateVersion;

    private static Version GetCurrentVersion()
    {
        var v = typeof(Program).Assembly.GetName().Version;
        return v == null ? new Version(1, 0, 0) : new Version(v.Major, v.Minor, Math.Max(0, v.Build));
    }

    private async Task<object> CheckForUpdateAsync()
    {
        var current = GetCurrentVersion();
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, $"{UpdateManifestUrl}?t={DateTimeOffset.UtcNow.ToUnixTimeSeconds()}");
            req.Headers.CacheControl = new System.Net.Http.Headers.CacheControlHeaderValue { NoCache = true };
            using var resp = await _http.SendAsync(req);
            if (!resp.IsSuccessStatusCode)
                return new { available = false, offline = true, currentVersion = current.ToString(3) };

            var json = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            var latestStr = root.TryGetProperty("version", out var vEl) ? (vEl.GetString() ?? "") : "";
            var installerUrl = root.TryGetProperty("installerUrl", out var uEl) ? (uEl.GetString() ?? "") : "";
            var notes = root.TryGetProperty("notes", out var nEl) ? (nEl.GetString() ?? "") : "";

            if (!Version.TryParse(latestStr.TrimStart('v', 'V'), out var latest))
                return new { available = false, offline = false, currentVersion = current.ToString(3) };

            var normalizedLatest = new Version(latest.Major, latest.Minor, Math.Max(0, latest.Build));
            bool available = normalizedLatest > current && installerUrl.StartsWith(AllowedDownloadPrefix, StringComparison.OrdinalIgnoreCase);
            if (available)
            {
                _pendingInstallerUrl = installerUrl;
                _pendingVersion = normalizedLatest.ToString(3);
                if (_notifiedUpdateVersion != _pendingVersion && !IsDisposed && IsHandleCreated)
                {
                    _notifiedUpdateVersion = _pendingVersion;
                    var notifyVer = _pendingVersion;
                    BeginInvoke((Action)(() =>
                    {
                        try
                        {
                            _tray.ShowBalloonTip(6000, "MyBuds2 Update Available", $"Version v{notifyVer} is ready to install.", ToolTipIcon.Info);
                        }
                        catch { }
                    }));
                }
            }
            return new
            {
                available,
                offline = false,
                currentVersion = current.ToString(3),
                latestVersion = normalizedLatest.ToString(3),
                notes
            };
        }
        catch
        {
            // Quiet offline fallback — app always works offline with Bluetooth only
            return new { available = false, offline = true, currentVersion = current.ToString(3) };
        }
    }

    private async Task<(bool ok, string error)> DownloadAndInstallUpdateAsync()
    {
        var url = _pendingInstallerUrl;
        if (string.IsNullOrWhiteSpace(url) || !url.StartsWith(AllowedDownloadPrefix, StringComparison.OrdinalIgnoreCase))
            return (false, "No verified update available.");

        try
        {
            using var dlClient = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
            var bytes = await dlClient.GetByteArrayAsync(url);
            if (bytes.Length < 100_000 || bytes[0] != (byte)'M' || bytes[1] != (byte)'Z')
                return (false, "Downloaded installer failed verification.");

            string setupPath = Path.Combine(Path.GetTempPath(), $"MyBuds2-Setup-{_pendingVersion ?? "latest"}.exe");
            await File.WriteAllBytesAsync(setupPath, bytes);

            Process.Start(new ProcessStartInfo(setupPath, "/SILENT /CLOSEAPPLICATIONS")
            {
                UseShellExecute = true
            });

            _ = Task.Run(async () =>
            {
                await Task.Delay(350);
                if (!IsDisposed && IsHandleCreated)
                    BeginInvoke((Action)Close);
            });
            return (true, "");
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    private async Task HandleClient(TcpClient client, string webRoot, string[] lanUrls)
    {
        using (client)
        {
            try
            {
                client.ReceiveTimeout = 5000;
                using var stream = client.GetStream();
                var headerBuf = new byte[16384];
                int read = await stream.ReadAsync(headerBuf);
                if (read <= 0) return;

                var reqStr = Encoding.UTF8.GetString(headerBuf, 0, read);
                int headerEnd = reqStr.IndexOf("\r\n\r\n", StringComparison.Ordinal);
                if (headerEnd < 0) return;
                var lines = reqStr[..headerEnd].Split("\r\n");
                var reqLine = lines[0].Split(' ');
                if (reqLine.Length < 2) return;

                string method = reqLine[0];
                string rawUrl = reqLine[1];
                int contentLength = 0;
                foreach (var line in lines.Skip(1))
                    if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase))
                        int.TryParse(line[15..].Trim(), out contentLength);

                string body = reqStr[(headerEnd + 4)..];
                int bodyBytesRead = Encoding.UTF8.GetByteCount(body);
                if (bodyBytesRead < contentLength)
                {
                    var rem = new byte[contentLength - bodyBytesRead];
                    int got = 0;
                    while (got < rem.Length) { int r = await stream.ReadAsync(rem.AsMemory(got)); if (r <= 0) break; got += r; }
                    body += Encoding.UTF8.GetString(rem, 0, got);
                }

                if (method == "OPTIONS") { await WriteResponse(stream, 204, "No Content", "text/plain", Array.Empty<byte>()); return; }
                var uri = new Uri("http://localhost" + rawUrl);
                string path = uri.AbsolutePath;

                if (path == "/api/status" && method == "GET")
                {
                    long since = 0;
                    foreach (var pair in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
                    {
                        var kv = pair.Split('=', 2);
                        if (kv.Length == 2 && kv[0] == "since") long.TryParse(kv[1], out since);
                    }
                    await WriteJson(stream, _rfcomm.GetStatus(since, lanUrls));
                    return;
                }
                if (path == "/api/update/check" && method == "GET")
                {
                    await WriteJson(stream, await CheckForUpdateAsync());
                    return;
                }
                if (path == "/api/update/install" && method == "POST")
                {
                    var (ok, err) = await DownloadAndInstallUpdateAsync();
                    await WriteJson(stream, new { ok, error = err }, ok ? 200 : 400);
                    return;
                }
                if (path == "/api/devices" && method == "GET")
                {
                    await WriteJson(stream, new { btRadioOn = NativeBt.IsRadioOn(), devices = NativeBt.ListPairedDevices() });
                    return;
                }
                if (path == "/api/bluetooth/power" && method == "POST")
                {
                    bool turnOn = true;
                    if (!string.IsNullOrWhiteSpace(body))
                    {
                        using var doc = JsonDocument.Parse(body);
                        if (doc.RootElement.TryGetProperty("on", out var onEl)) turnOn = onEl.GetBoolean();
                    }
                    bool ok = NativeBt.SetRadioPower(turnOn, out var err);
                    if (ok) for (int i = 0; i < 12; i++) { if (NativeBt.IsRadioOn() == turnOn) break; Thread.Sleep(250); }
                    await WriteJson(stream, new { ok, btRadioOn = NativeBt.IsRadioOn(), error = err }, ok ? 200 : 500);
                    return;
                }
                if (path == "/api/scan" && (method == "POST" || method == "GET"))
                {
                    bool ready = _rfcomm.EnsureRadioOn(out bool turnedOn, out var radioErr);
                    if (!ready) { await WriteJson(stream, new { ok = false, btRadioOn = false, turnedOn, error = radioErr, devices = Array.Empty<DeviceDto>() }, 500); return; }
                    var scanned = await Task.Run(() => NativeBt.ScanDevices(4));
                    await WriteJson(stream, new { ok = true, btRadioOn = true, turnedOn, devices = scanned });
                    return;
                }
                if (path == "/api/connect" && method == "POST")
                {
                    string? mac = null;
                    if (!string.IsNullOrWhiteSpace(body))
                    {
                        using var doc = JsonDocument.Parse(body);
                        if (doc.RootElement.TryGetProperty("mac", out var m)) mac = m.GetString();
                    }
                    bool ok = await Task.Run(() => _rfcomm.Connect(mac));
                    await WriteJson(stream, new { ok, status = _rfcomm.GetStatus(0, lanUrls) });
                    return;
                }
                if (path == "/api/disconnect" && method == "POST")
                {
                    _rfcomm.Disconnect();
                    await WriteJson(stream, new { ok = true });
                    return;
                }
                if (path == "/api/send" && method == "POST")
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    string hex = doc.RootElement.TryGetProperty("hex", out var h) ? (h.GetString() ?? "") : "";
                    string? label = doc.RootElement.TryGetProperty("label", out var l) ? l.GetString() : null;
                    bool ok = _rfcomm.SendHex(hex, label);
                    await WriteJson(stream, new { ok }, ok ? 200 : 400);
                    return;
                }

                string rel = path == "/" ? "index.html" : Uri.UnescapeDataString(path.TrimStart('/'));
                string full = Path.GetFullPath(Path.Combine(webRoot, rel));
                if (!full.StartsWith(webRoot, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
                {
                    await WriteResponse(stream, 404, "Not Found", "text/plain", Encoding.UTF8.GetBytes("Not found"));
                    return;
                }
                await WriteResponse(stream, 200, "OK", GetMime(full), await File.ReadAllBytesAsync(full));
            }
            catch { }
        }
    }

    private static string GetMime(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "application/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".ico" => "image/x-icon",
        ".webp" => "image/webp",
        ".json" => "application/json; charset=utf-8",
        _ => "application/octet-stream"
    };

    private static async Task WriteResponse(NetworkStream stream, int code, string reason, string contentType, byte[] body)
    {
        var headers =
            $"HTTP/1.1 {code} {reason}\r\n" +
            $"Content-Type: {contentType}\r\n" +
            $"Content-Length: {body.Length}\r\n" +
            "Cache-Control: no-store\r\n" +
            "Connection: close\r\n\r\n";
        await stream.WriteAsync(Encoding.ASCII.GetBytes(headers));
        if (body.Length > 0) await stream.WriteAsync(body);
    }

    private static Task WriteJson(NetworkStream stream, object obj, int code = 200)
        => WriteResponse(stream, code, code == 200 ? "OK" : "Bad Request", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(JsonSerializer.Serialize(obj)));
}

static class Program
{
    [STAThread]
    static void Main()
    {
        using var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, "MyBuds2_ShowWindow_Event");
        using var mutex = new Mutex(true, "MyBuds2_Desktop_SingleInstance", out bool isNew);
        if (!isNew)
        {
            showEvent.Set();
            return;
        }

        string webRoot = Path.Combine(AppContext.BaseDirectory, "www");
        if (!File.Exists(Path.Combine(webRoot, "index.html")))
        {
            webRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", ".."));
        }

        var rfcomm = new RfcommManager();
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;

        ApplicationConfiguration.Initialize();
        Application.Run(new MyBudsMainForm(webRoot, rfcomm, listener, port, Array.Empty<string>(), showEvent));
    }
}
