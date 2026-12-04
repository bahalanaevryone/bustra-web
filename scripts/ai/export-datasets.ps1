param([string]$OutputDirectory = '.artifacts/training-data')
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$exports = @(
 @{ Name='eta'; Sql='export-samples.sql'; Columns=@('trip_id','bus_id','origin_terminal_id','destination_terminal_id','remaining_road_distance_m','routing_minutes','speed_kmh','observed_at','actual_arrival_at','actual_remaining_minutes') },
 @{ Name='terminal-hours'; Sql='export-terminal-hours.sql'; Columns=@('terminal_id','hour_start','boardings','verified_bus_arrivals','data_kind') }
)
foreach ($export in $exports) {
 $raw = & supabase.cmd db query --linked --file (Join-Path $PSScriptRoot $export.Sql) --output json
 if ($LASTEXITCODE -ne 0) { throw "Failed to export $($export.Name)." }
 $result = ($raw -join "`n") | ConvertFrom-Json
 if ($null -eq $result.rows) { throw 'Unexpected database export response.' }
 $rows = @($result.rows)
 $path = Join-Path $OutputDirectory ($export.Name + '.csv')
 # Explicit headers preserve an honest empty dataset when the database returns zero rows.
 if ($rows.Count -eq 0) {
  ($export.Columns -join ',') | Set-Content -Encoding UTF8 -LiteralPath $path
 } else {
  $rows | Select-Object -Property $export.Columns | Export-Csv -NoTypeInformation -Encoding UTF8 -LiteralPath $path
 }
 [pscustomobject]@{ dataset=$export.Name; rows=$rows.Count; path=$path } | ConvertTo-Json -Compress
}
