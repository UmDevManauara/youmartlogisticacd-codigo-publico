param([Parameter(Mandatory=$true)][string]$Printer,[Parameter(Mandatory=$true)][string]$File)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class RawPrinter {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Ansi)] class DOCINFOA {[MarshalAs(UnmanagedType.LPStr)]public string pDocName;[MarshalAs(UnmanagedType.LPStr)]public string pOutputFile;[MarshalAs(UnmanagedType.LPStr)]public string pDataType;}
 [DllImport("winspool.drv",SetLastError=true,CharSet=CharSet.Ansi)]static extern bool OpenPrinter(string n,out IntPtr h,IntPtr d);
 [DllImport("winspool.drv",SetLastError=true)]static extern bool ClosePrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true,CharSet=CharSet.Ansi)]static extern int StartDocPrinter(IntPtr h,int l,[In]DOCINFOA d);[DllImport("winspool.drv",SetLastError=true)]static extern bool EndDocPrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true)]static extern bool StartPagePrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true)]static extern bool EndPagePrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true)]static extern bool WritePrinter(IntPtr h,byte[] b,int c,out int w);
 public static int Send(string n,byte[] b){IntPtr h;if(!OpenPrinter(n,out h,IntPtr.Zero))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());try{var d=new DOCINFOA{pDocName="Etiqueta Youmart",pDataType="RAW"};if(StartDocPrinter(h,1,d)==0)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());try{StartPagePrinter(h);int w;if(!WritePrinter(h,b,b.Length,out w)||w!=b.Length)throw new Exception("Envio incompleto para a impressora.");EndPagePrinter(h);return w;}finally{EndDocPrinter(h);}}finally{ClosePrinter(h);}}
}
'@
$bytes=[IO.File]::ReadAllBytes($File)
[void][RawPrinter]::Send($Printer,$bytes)
