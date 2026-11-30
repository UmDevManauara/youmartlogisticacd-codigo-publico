param([string]$Server="https://youmartlogisticacd.lovable.app",[string]$Printer="")
$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class YoumartRawPrinter {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Ansi)] class DOCINFOA {[MarshalAs(UnmanagedType.LPStr)]public string pDocName;[MarshalAs(UnmanagedType.LPStr)]public string pOutputFile;[MarshalAs(UnmanagedType.LPStr)]public string pDataType;}
 [DllImport("winspool.drv",SetLastError=true,CharSet=CharSet.Ansi)]static extern bool OpenPrinter(string n,out IntPtr h,IntPtr d);
 [DllImport("winspool.drv",SetLastError=true)]static extern bool ClosePrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true,CharSet=CharSet.Ansi)]static extern int StartDocPrinter(IntPtr h,int l,[In]DOCINFOA d);[DllImport("winspool.drv",SetLastError=true)]static extern bool EndDocPrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true)]static extern bool StartPagePrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true)]static extern bool EndPagePrinter(IntPtr h);[DllImport("winspool.drv",SetLastError=true)]static extern bool WritePrinter(IntPtr h,byte[] b,int c,out int w);
 public static void Send(string n,string z){var b=System.Text.Encoding.ASCII.GetBytes(z);IntPtr h;if(!OpenPrinter(n,out h,IntPtr.Zero))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());try{var d=new DOCINFOA{pDocName="Etiqueta Youmart",pDataType="RAW"};if(StartDocPrinter(h,1,d)==0)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());try{StartPagePrinter(h);int w;if(!WritePrinter(h,b,b.Length,out w)||w!=b.Length)throw new Exception("Envio incompleto para a impressora.");EndPagePrinter(h);}finally{EndDocPrinter(h);}}finally{ClosePrinter(h);}}
}
'@
$dataDir=Join-Path $env:LOCALAPPDATA "Youmart\Emissor"
$configPath=Join-Path $dataDir "config.json"
New-Item -ItemType Directory -Force -Path $dataDir|Out-Null
if(Test-Path $configPath){$config=Get-Content -Raw $configPath|ConvertFrom-Json}else{
 $rng=New-Object Security.Cryptography.RNGCryptoServiceProvider;$bytes=New-Object byte[] 32;$rng.GetBytes($bytes);$rng.Dispose()
 $config=[pscustomobject]@{id=[guid]::NewGuid().ToString();token=[Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_');code=(Get-Random -Minimum 100000 -Maximum 999999).ToString();printer=$Printer;server=$Server}
 $config|ConvertTo-Json|Set-Content -Encoding UTF8 $configPath
}
function TokenHash { $sha=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($config.token)))).Replace('-','').ToLower()}finally{$sha.Dispose()} }
$headers=@{"x-youmart-pwa"="1";"x-printer-id"=$config.id;Authorization="Bearer $($config.token)"}
$historyPath=Join-Path $dataDir "historico.json";$previewDir=Join-Path $dataDir "etiquetas";New-Item -ItemType Directory -Force -Path $previewDir|Out-Null
function Save-Preview($job,$ok){$path=Join-Path $previewDir "$($job.id).png";$bmp=New-Object Drawing.Bitmap(600,400);$g=[Drawing.Graphics]::FromImage($bmp);try{$g.Clear([Drawing.Color]::White);$g.DrawRectangle((New-Object Drawing.Pen([Drawing.Color]::Black,3)),12,12,576,376);$g.DrawString("Youmart CD",(New-Object Drawing.Font("Segoe UI",21,[Drawing.FontStyle]::Bold)),[Drawing.Brushes]::Black,30,28);$g.DrawString("Caixa",(New-Object Drawing.Font("Segoe UI",17,[Drawing.FontStyle]::Bold)),[Drawing.Brushes]::Black,30,75);$g.DrawString([string]$job.codigo,(New-Object Drawing.Font("Consolas",27,[Drawing.FontStyle]::Bold)),[Drawing.Brushes]::Black,30,130);$g.DrawString("$($job.unidades) unidades",(New-Object Drawing.Font("Segoe UI",20,[Drawing.FontStyle]::Bold)),[Drawing.Brushes]::Black,30,195);$g.DrawString("Escanear caixa",(New-Object Drawing.Font("Segoe UI",13,[Drawing.FontStyle]::Bold)),[Drawing.Brushes]::Black,30,315);$hash=[Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes([string]$job.codigo));for($y=0;$y-lt 21;$y++){for($x=0;$x-lt 21;$x++){if((($hash[($x+$y*21)%32]-shr (($x+$y)%8))-band 1)-eq 1){$g.FillRectangle([Drawing.Brushes]::Black,350+$x*10,85+$y*10,10,10)}}};$bmp.Save($path,[Drawing.Imaging.ImageFormat]::Png)}finally{$g.Dispose();$bmp.Dispose()};$items=@();if(Test-Path $historyPath){$items=@(Get-Content -Raw $historyPath|ConvertFrom-Json)};$items=@([pscustomobject]@{at=(Get-Date).ToString("o");code=$job.codigo;size="60 × 40 mm";status=$(if($ok){"Impresso"}else{"Falhou"});image=$path})+$items;$items|Select-Object -First 200|ConvertTo-Json|Set-Content -Encoding UTF8 $historyPath;Refresh-History}
function Refresh-History{$history.Items.Clear();if(Test-Path $historyPath){@(Get-Content -Raw $historyPath|ConvertFrom-Json)|ForEach-Object{$item=New-Object Windows.Forms.ListViewItem(([datetime]$_.at).ToString("dd/MM HH:mm"));[void]$item.SubItems.Add($_.code);[void]$item.SubItems.Add($_.size);[void]$item.SubItems.Add($_.status);$item.Tag=$_.image;[void]$history.Items.Add($item)}}}
$form=New-Object Windows.Forms.Form;$form.Text="Emissor Youmart";$form.Size=New-Object Drawing.Size(760,610);$form.StartPosition="CenterScreen";$form.Font=New-Object Drawing.Font("Segoe UI",10)
$title=New-Object Windows.Forms.Label;$title.Text="Emissor de etiquetas Youmart";$title.Font=New-Object Drawing.Font("Segoe UI",16,[Drawing.FontStyle]::Bold);$title.AutoSize=$true;$title.Location=New-Object Drawing.Point(20,18);$form.Controls.Add($title)
$status=New-Object Windows.Forms.Label;$status.Text="Iniciando…";$status.AutoSize=$false;$status.Size=New-Object Drawing.Size(380,45);$status.Location=New-Object Drawing.Point(20,58);$form.Controls.Add($status)
$code=New-Object Windows.Forms.Label;$code.Text=$config.code;$code.Font=New-Object Drawing.Font("Consolas",27,[Drawing.FontStyle]::Bold);$code.AutoSize=$true;$code.Location=New-Object Drawing.Point(20,105);$form.Controls.Add($code)
$combo=New-Object Windows.Forms.ComboBox;$combo.DropDownStyle="DropDownList";$combo.Location=New-Object Drawing.Point(20,170);$combo.Size=New-Object Drawing.Size(420,30);Get-Printer|ForEach-Object{[void]$combo.Items.Add($_.Name)};if($config.printer){$combo.SelectedItem=$config.printer};if($combo.SelectedIndex-lt 0 -and $combo.Items.Count){$combo.SelectedIndex=0};$form.Controls.Add($combo)
$save=New-Object Windows.Forms.Button;$save.Text="Usar esta impressora";$save.Location=New-Object Drawing.Point(455,168);$save.Size=New-Object Drawing.Size(180,30);$save.Add_Click({$config.printer=[string]$combo.SelectedItem;$config|ConvertTo-Json|Set-Content -Encoding UTF8 $configPath;$status.Text="Impressora salva. Aguardando etiquetas…"});$form.Controls.Add($save)
$historyTitle=New-Object Windows.Forms.Label;$historyTitle.Text="Histórico de etiquetas";$historyTitle.Font=New-Object Drawing.Font("Segoe UI",12,[Drawing.FontStyle]::Bold);$historyTitle.AutoSize=$true;$historyTitle.Location=New-Object Drawing.Point(20,225);$form.Controls.Add($historyTitle)
$history=New-Object Windows.Forms.ListView;$history.View="Details";$history.FullRowSelect=$true;$history.Location=New-Object Drawing.Point(20,255);$history.Size=New-Object Drawing.Size(420,285);[void]$history.Columns.Add("Data",100);[void]$history.Columns.Add("Código",120);[void]$history.Columns.Add("L × A",100);[void]$history.Columns.Add("Resultado",90);$form.Controls.Add($history)
$preview=New-Object Windows.Forms.PictureBox;$preview.Location=New-Object Drawing.Point(455,255);$preview.Size=New-Object Drawing.Size(270,180);$preview.SizeMode="Zoom";$preview.BorderStyle="FixedSingle";$form.Controls.Add($preview)
$model=New-Object Windows.Forms.Label;$model.Text="Modelo: 60 × 40 mm (largura × altura)";$model.AutoSize=$true;$model.Location=New-Object Drawing.Point(455,448);$form.Controls.Add($model)
$history.Add_SelectedIndexChanged({if($history.SelectedItems.Count){$p=[string]$history.SelectedItems[0].Tag;if(Test-Path $p){if($preview.Image){$preview.Image.Dispose()};$preview.Image=[Drawing.Image]::FromFile($p)}}});Refresh-History
$timer=New-Object Windows.Forms.Timer;$timer.Interval=3000;$running=$false
$timer.Add_Tick({if($running){return};$script:running=$true;try{
 $pair=@{id=$config.id;name=$env:COMPUTERNAME;code=$config.code;tokenHash=(TokenHash)}|ConvertTo-Json
 $paired=Invoke-RestMethod -Method Post -Uri "$($config.server)/api/pwa/print-bridge/pair" -Headers @{"x-youmart-pwa"="1"} -ContentType "application/json" -Body $pair
 if(-not $paired.active){$status.Text="Cadastre este código em Gestão > Emissores:";$code.Visible=$true;return}
 $code.Visible=$false;if(-not $config.printer){$status.Text="Escolha a impressora abaixo.";return}
 $claim=Invoke-RestMethod -Method Post -Uri "$($config.server)/api/pwa/print-bridge/claim" -Headers $headers -ContentType "application/json" -Body "{}"
 if(-not $claim.job){$status.Text="Conectado · aguardando etiquetas";return}
 try{[YoumartRawPrinter]::Send($config.printer,[string]$claim.job.zpl);$finish=@{jobId=$claim.job.id;ok=$true}|ConvertTo-Json;$status.Text="Impresso: $($claim.job.codigo)";Save-Preview $claim.job $true}catch{$finish=@{jobId=$claim.job.id;ok=$false;error=$_.Exception.Message}|ConvertTo-Json;$status.Text="Falha: $($_.Exception.Message)";Save-Preview $claim.job $false}
 Invoke-RestMethod -Method Post -Uri "$($config.server)/api/pwa/print-bridge/finish" -Headers $headers -ContentType "application/json" -Body $finish|Out-Null
}catch{$status.Text="Sem conexão: $($_.Exception.Message)"}finally{$script:running=$false}})
$form.Add_Shown({$timer.Start()});$form.Add_FormClosed({$timer.Stop()});[void]$form.ShowDialog()
