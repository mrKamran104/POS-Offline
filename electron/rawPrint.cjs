/**
 * Windows raw printer (Winspool) — ESC/POS cash-drawer kick / cut.
 * No native npm deps; PowerShell + Add-Type.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getEditionProductName } = require('./editionBrand.cjs');

/** ESC p 0 25 250 — open cash drawer pin 2 */
const DRAWER_KICK = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);

function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

/**
 * Send raw bytes to a Windows printer by name.
 * @param {string} printerName
 * @param {Buffer} data
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
function sendRawToPrinter(printerName, data) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: 'Raw printer kick is only supported on Windows' });
      return;
    }
    if (!printerName || !String(printerName).trim()) {
      resolve({ ok: false, error: 'Printer name required' });
      return;
    }
    const tmp = path.join(os.tmpdir(), `payilo-raw-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
    try {
      fs.writeFileSync(tmp, data);
    } catch (e) {
      resolve({ ok: false, error: e.message || String(e) });
      return;
    }

    const docName = getEditionProductName(process.env.SHOP_TYPE)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');

    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;
public class PayiloRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);
  public static bool SendBytes(string printerName, byte[] bytes) {
    IntPtr hPrinter;
    if (!OpenPrinter(printerName.Normalize(), out hPrinter, IntPtr.Zero)) return false;
    var di = new DOCINFOA();
    di.pDocName = "${docName}";
    di.pDataType = "RAW";
    if (!StartDocPrinter(hPrinter, 1, di)) { ClosePrinter(hPrinter); return false; }
    StartPagePrinter(hPrinter);
    IntPtr p = Marshal.AllocCoTaskMem(bytes.Length);
    Marshal.Copy(bytes, 0, p, bytes.Length);
    int written;
    bool ok = WritePrinter(hPrinter, p, bytes.Length, out written);
    Marshal.FreeCoTaskMem(p);
    EndPagePrinter(hPrinter);
    EndDocPrinter(hPrinter);
    ClosePrinter(hPrinter);
    return ok;
  }
}
"@
$bytes = [System.IO.File]::ReadAllBytes(${psQuote(tmp)})
$ok = [PayiloRawPrinter]::SendBytes(${psQuote(String(printerName).trim())}, $bytes)
if (-not $ok) { throw "WritePrinter failed for ${String(printerName).replace(/"/g, '')}" }
`;

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 15000 },
      (err) => {
        try {
          fs.unlinkSync(tmp);
        } catch {
          /* ignore */
        }
        if (err) {
          resolve({ ok: false, error: err.message || String(err) });
        } else {
          resolve({ ok: true });
        }
      }
    );
  });
}

function openCashDrawer(printerName) {
  return sendRawToPrinter(printerName, DRAWER_KICK);
}

module.exports = {
  sendRawToPrinter,
  openCashDrawer,
  DRAWER_KICK,
};
