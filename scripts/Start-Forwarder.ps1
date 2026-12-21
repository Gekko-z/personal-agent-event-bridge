$ErrorActionPreference='Stop'
function Read-BridgeSecret([string]$Prompt) {
    $secret=Read-Host -Prompt $Prompt -AsSecureString
    try { return [Net.NetworkCredential]::new('', $secret).Password }
    finally { $secret.Dispose() }
}
$keys=@{site=(Read-BridgeSecret 'Private Site service token');bridge=(Read-BridgeSecret 'Bridge key')}
try { $keys | ConvertTo-Json -Compress | node (Join-Path $PSScriptRoot 'Forward-Feishu-Incoming.cjs') }
finally { $keys.Clear() }
