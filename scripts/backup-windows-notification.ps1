param([Parameter(Mandatory = $true)][string]$Message)

$ErrorActionPreference = 'Stop'
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
$manager = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$toastType = [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime]
$notifierType = [Windows.UI.Notifications.ToastNotifier, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xmlType = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$xml = $xmlType::new()
$escaped = [System.Security.SecurityElement]::Escape($Message)
$xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>Evolution Lab - Respaldos</text><text>$escaped</text></binding></visual></toast>")
$toast = $toastType::new($xml)
$toast.Tag = 'evolab-backup'
$toast.Group = 'evolution-lab'
$notifier = $manager::CreateToastNotifier($app) -as $notifierType
if ($notifier.Setting -and [string]$notifier.Setting -ne 'Enabled') {
    throw "Windows tiene desactivados los avisos de PowerShell ($($notifier.Setting))."
}
$notifier.Show($toast)
Write-Output 'Aviso entregado al centro de notificaciones de Windows.'
