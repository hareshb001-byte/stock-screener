param(
    [int]$Port = 8765
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[System.Net.ServicePointManager]::DefaultConnectionLimit = 64

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$UniverseCachePath = Join-Path $RootDir "nse-universe-cache.json"

$Listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $Port)
$Listener.Start()

Write-Host "NSE Minervini AI Scanner running at http://localhost:$Port/ (all Host headers accepted)" -ForegroundColor Green
Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray

$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".ico"  = "image/x-icon"
}

$ChartCache = [System.Collections.Concurrent.ConcurrentDictionary[string, object]]::new()

function Write-HttpResponse {
    param(
        [System.IO.Stream]$Stream,
        [int]$StatusCode,
        [string]$StatusText,
        [string]$ContentType,
        [byte[]]$BodyBytes
    )
    $Header = "HTTP/1.1 $StatusCode $StatusText`r`n" +
              "Content-Type: $ContentType`r`n" +
              "Content-Length: $($BodyBytes.Length)`r`n" +
              "Access-Control-Allow-Origin: *`r`n" +
              "Access-Control-Allow-Methods: GET, POST, OPTIONS`r`n" +
              "Access-Control-Allow-Headers: Content-Type`r`n" +
              "Connection: close`r`n`r`n"
    $HeaderBytes = [System.Text.Encoding]::ASCII.GetBytes($Header)
    $Stream.Write($HeaderBytes, 0, $HeaderBytes.Length)
    if ($BodyBytes.Length -gt 0) {
        $Stream.Write($BodyBytes, 0, $BodyBytes.Length)
    }
    $Stream.Flush()
}

function Send-JsonResponse {
    param(
        [System.IO.Stream]$Stream,
        [int]$StatusCode,
        [string]$JsonBody
    )
    $StatusText = switch ($StatusCode) {
        200 { "OK" }
        400 { "Bad Request" }
        403 { "Forbidden" }
        404 { "Not Found" }
        502 { "Bad Gateway" }
        default { "Internal Server Error" }
    }
    $Bytes = [System.Text.Encoding]::UTF8.GetBytes($JsonBody)
    Write-HttpResponse -Stream $Stream -StatusCode $StatusCode -StatusText $StatusText -ContentType "application/json; charset=utf-8" -BodyBytes $Bytes
}

function Parse-QueryString {
    param([string]$QueryRaw)
    $Map = @{}
    if ([string]::IsNullOrWhiteSpace($QueryRaw)) { return $Map }
    foreach ($pair in $QueryRaw.Split("&")) {
        if ([string]::IsNullOrWhiteSpace($pair)) { continue }
        $kv = $pair.Split("=", 2)
        $k = [System.Uri]::UnescapeDataString($kv[0].Replace("+", " "))
        $v = if ($kv.Length -gt 1) { [System.Uri]::UnescapeDataString($kv[1].Replace("+", " ")) } else { "" }
        $Map[$k] = $v
    }
    return $Map
}

function Fetch-TextUrl {
    param([string]$Url, [int]$TimeoutSec = 15)
    $Req = [System.Net.HttpWebRequest]::Create($Url)
    $Req.Method = "GET"
    $Req.Timeout = $TimeoutSec * 1000
    $Req.ReadWriteTimeout = $TimeoutSec * 1000
    $Req.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
    $Req.Accept = "application/json, text/csv, */*"
    $Req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
    $Resp = $Req.GetResponse()
    try {
        $Stream = $Resp.GetResponseStream()
        $Reader = New-Object System.IO.StreamReader($Stream, [System.Text.Encoding]::UTF8)
        return $Reader.ReadToEnd()
    } finally {
        $Resp.Close()
    }
}

function Get-ChartRawCached {
    param(
        [string]$Symbol,
        [string]$Range = "2y",
        [string]$Interval = "1d",
        [switch]$ForceRefresh
    )
    $CleanSym = $Symbol.Trim().ToUpper()
    if (-not ($CleanSym.StartsWith("^") -or $CleanSym.EndsWith(".NS") -or $CleanSym.EndsWith(".BO"))) {
        $CleanSym = "$CleanSym.NS"
    }
    $CacheKey = "${CleanSym}|${Range}|${Interval}"
    $Cached = $null
    if (-not $ForceRefresh -and $ChartCache.TryGetValue($CacheKey, [ref]$Cached)) {
        if (([DateTime]::UtcNow - $Cached.ts).TotalMinutes -lt 20) {
            return $Cached.raw
        }
    }

    $EncodedSym = [System.Uri]::EscapeDataString($CleanSym)
    $Url1 = "https://query1.finance.yahoo.com/v8/finance/chart/${EncodedSym}?range=${Range}&interval=${Interval}&includePrePost=false&events=div,splits"
    $Raw = $null
    try {
        $Raw = Fetch-TextUrl -Url $Url1 -TimeoutSec 12
    } catch {
        $Url2 = "https://query2.finance.yahoo.com/v8/finance/chart/${EncodedSym}?range=${Range}&interval=${Interval}&includePrePost=false&events=div,splits"
        $Raw = Fetch-TextUrl -Url $Url2 -TimeoutSec 12
    }

    $ChartCache[$CacheKey] = @{ ts = [DateTime]::UtcNow; raw = $Raw }
    return $Raw
}

function Parse-CsvSafe {
    param([string]$CsvText)
    if ([string]::IsNullOrWhiteSpace($CsvText)) { return @() }
    return ($CsvText | ConvertFrom-Csv)
}

function Build-NseUniverseJson {
    if (Test-Path $UniverseCachePath) {
        $Age = ([DateTime]::UtcNow - (Get-Item $UniverseCachePath).LastWriteTimeUtc).TotalHours
        if ($Age -lt 12) {
            return [System.IO.File]::ReadAllText($UniverseCachePath, [System.Text.Encoding]::UTF8)
        }
    }

    $EqCsv = Fetch-TextUrl -Url "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv" -TimeoutSec 20
    $EqRows = Parse-CsvSafe -CsvText $EqCsv

    $LargeSet = @{}
    $MidSet = @{}
    $SmallSet = @{}
    $IndustryMap = @{}

    $IndexConfigs = @(
        @{ Url = "https://nsearchives.nseindia.com/content/indices/ind_nifty100list.csv"; Target = $LargeSet },
        @{ Url = "https://nsearchives.nseindia.com/content/indices/ind_niftymidcap150list.csv"; Target = $MidSet },
        @{ Url = "https://nsearchives.nseindia.com/content/indices/ind_niftysmallcap250list.csv"; Target = $SmallSet },
        @{ Url = "https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv"; Target = $null }
    )

    foreach ($cfg in $IndexConfigs) {
        try {
            $Txt = Fetch-TextUrl -Url $cfg.Url -TimeoutSec 12
            $Rows = Parse-CsvSafe -CsvText $Txt
            foreach ($r in $Rows) {
                $sym = ($r.Symbol -as [string])
                if ([string]::IsNullOrWhiteSpace($sym)) { continue }
                $sym = $sym.Trim().ToUpper()
                if ($null -ne $cfg.Target) { $cfg.Target[$sym] = $true }
                if (-not [string]::IsNullOrWhiteSpace($r.Industry)) {
                    $IndustryMap[$sym] = $r.Industry.Trim()
                }
            }
        } catch {}
    }

    $NowDate = [DateTime]::UtcNow.Date
    $IpoCutoff = $NowDate.AddDays(-540)
    $Stocks = New-Object System.Collections.Generic.List[object]

    foreach ($row in $EqRows) {
        $symProp = $row.PSObject.Properties["SYMBOL"]
        $nameProp = $row.PSObject.Properties["NAME OF COMPANY"]
        $seriesProp = $row.PSObject.Properties[" SERIES"]
        if ($null -eq $seriesProp) { $seriesProp = $row.PSObject.Properties["SERIES"] }
        $dateProp = $row.PSObject.Properties[" DATE OF LISTING"]
        if ($null -eq $dateProp) { $dateProp = $row.PSObject.Properties["DATE OF LISTING"] }

        if ($null -eq $symProp -or [string]::IsNullOrWhiteSpace($symProp.Value)) { continue }
        $ticker = $symProp.Value.Trim().ToUpper()
        $series = if ($seriesProp -and $seriesProp.Value) { $seriesProp.Value.Trim().ToUpper() } else { "EQ" }
        if ($series -ne "EQ" -and $series -ne "BE") { continue }

        $compName = if ($nameProp -and $nameProp.Value) { $nameProp.Value.Trim() } else { $ticker }
        $listDateRaw = if ($dateProp -and $dateProp.Value) { $dateProp.Value.Trim() } else { "" }
        $listDateIso = ""
        $isIpo = $false
        if (-not [string]::IsNullOrWhiteSpace($listDateRaw)) {
            $parsedDt = [DateTime]::MinValue
            if ([DateTime]::TryParse($listDateRaw, [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::None, [ref]$parsedDt)) {
                $listDateIso = $parsedDt.ToString("yyyy-MM-dd")
                if ($parsedDt -ge $IpoCutoff) { $isIpo = $true }
            }
        }

        $cap = "Small / Micro Cap"
        if ($LargeSet.ContainsKey($ticker)) { $cap = "Large Cap" }
        elseif ($MidSet.ContainsKey($ticker)) { $cap = "Mid Cap" }
        elseif ($SmallSet.ContainsKey($ticker)) { $cap = "Small Cap" }

        $sector = if ($IndustryMap.ContainsKey($ticker)) { $IndustryMap[$ticker] } else { "NSE Equity" }

        $Stocks.Add(@{
            symbol      = "$ticker.NS"
            ticker      = $ticker
            name        = $compName
            series      = $series
            listingDate = $listDateIso
            isIpo       = $isIpo
            capSegment  = $cap
            sector      = $sector
        })
    }

    $Payload = @{
        updatedAt = [DateTime]::UtcNow.ToString("o")
        total     = $Stocks.Count
        stocks    = $Stocks
    } | ConvertTo-Json -Depth 4 -Compress

    [System.IO.File]::WriteAllText($UniverseCachePath, $Payload, [System.Text.Encoding]::UTF8)
    return $Payload
}

$RunspacePool = [System.Management.Automation.Runspaces.RunspaceFactory]::CreateRunspacePool(1, 14)
$RunspacePool.Open()

$BatchWorkerScript = {
    param([string]$Symbol, [string]$Range, [string]$Interval)
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $CleanSym = $Symbol.Trim().ToUpper()
    if (-not ($CleanSym.StartsWith("^") -or $CleanSym.EndsWith(".NS") -or $CleanSym.EndsWith(".BO"))) {
        $CleanSym = "$CleanSym.NS"
    }
    $EncodedSym = [System.Uri]::EscapeDataString($CleanSym)
    $Headers = @{
        "User-Agent" = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
        "Accept"     = "application/json"
    }
    foreach ($hostName in @("query1.finance.yahoo.com", "query2.finance.yahoo.com")) {
        $Url = "https://${hostName}/v8/finance/chart/${EncodedSym}?range=${Range}&interval=${Interval}&includePrePost=false"
        try {
            $Req = [System.Net.HttpWebRequest]::Create($Url)
            $Req.Method = "GET"
            $Req.Timeout = 10000
            $Req.ReadWriteTimeout = 10000
            $Req.UserAgent = $Headers["User-Agent"]
            $Req.Accept = "application/json"
            $Req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
            $Resp = $Req.GetResponse()
            try {
                $Reader = New-Object System.IO.StreamReader($Resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
                $Content = $Reader.ReadToEnd()
                return @{ symbol = $CleanSym; ok = $true; raw = $Content }
            } finally {
                $Resp.Close()
            }
        } catch {
            $LastErr = $_.Exception.Message
        }
    }
    return @{ symbol = $CleanSym; ok = $false; error = $LastErr }
}

function Read-HttpRequest {
    param([System.Net.Sockets.NetworkStream]$Stream)
    $Buffer = New-Object byte[] 4096
    $Mem = New-Object System.IO.MemoryStream
    $HeaderEnd = -1
    while ($true) {
        $Read = $Stream.Read($Buffer, 0, $Buffer.Length)
        if ($Read -le 0) { break }
        $Mem.Write($Buffer, 0, $Read)
        $AllBytes = $Mem.ToArray()
        $HeaderStr = [System.Text.Encoding]::ASCII.GetString($AllBytes)
        $HeaderEnd = $HeaderStr.IndexOf("`r`n`r`n")
        if ($HeaderEnd -ge 0) { break }
        if ($AllBytes.Length -gt 65536) { break }
    }
    if ($HeaderEnd -lt 0) { return $null }

    $AllBytes = $Mem.ToArray()
    $HeaderText = [System.Text.Encoding]::ASCII.GetString($AllBytes, 0, $HeaderEnd)
    $Lines = $HeaderText -split "`r`n"
    $ReqLine = $Lines[0].Split(" ")
    if ($ReqLine.Length -lt 2) { return $null }

    $Method = $ReqLine[0].ToUpper()
    $RawTarget = $ReqLine[1]
    $ContentLength = 0
    for ($i = 1; $i -lt $Lines.Length; $i++) {
        if ($Lines[$i] -match "^Content-Length:\s*(\d+)") {
            $ContentLength = [int]$Matches[1]
        }
    }

    $BodyStart = $HeaderEnd + 4
    $AlreadyRead = $AllBytes.Length - $BodyStart
    while ($AlreadyRead -lt $ContentLength) {
        $Read = $Stream.Read($Buffer, 0, $Buffer.Length)
        if ($Read -le 0) { break }
        $Mem.Write($Buffer, 0, $Read)
        $AlreadyRead += $Read
    }

    $FinalBytes = $Mem.ToArray()
    $BodyText = ""
    if ($ContentLength -gt 0 -and $FinalBytes.Length -ge ($BodyStart + $ContentLength)) {
        $BodyText = [System.Text.Encoding]::UTF8.GetString($FinalBytes, $BodyStart, $ContentLength)
    }

    $QIdx = $RawTarget.IndexOf("?")
    $Path = if ($QIdx -ge 0) { $RawTarget.Substring(0, $QIdx) } else { $RawTarget }
    $QueryRaw = if ($QIdx -ge 0) { $RawTarget.Substring($QIdx + 1) } else { "" }

    return @{
        Method = $Method
        Path   = $Path
        Query  = (Parse-QueryString -QueryRaw $QueryRaw)
        Body   = $BodyText
    }
}

try {
    while ($true) {
        $Client = $Listener.AcceptTcpClient()
        try {
            $Client.ReceiveTimeout = 10000
            $Client.SendTimeout = 20000
            $Stream = $Client.GetStream()
            $Req = Read-HttpRequest -Stream $Stream
            if ($null -eq $Req) { continue }

            $Path = $Req.Path
            $Method = $Req.Method

            if ($Method -eq "OPTIONS") {
                Write-HttpResponse -Stream $Stream -StatusCode 200 -StatusText "OK" -ContentType "text/plain" -BodyBytes ([byte[]]@())
                continue
            }

            if ($Path -eq "/api/health") {
                Send-JsonResponse -Stream $Stream -StatusCode 200 -JsonBody '{"ok":true,"service":"nse-minervini-scanner"}'
                continue
            }

            if ($Path -eq "/api/nse-universe") {
                try {
                    $UniverseJson = Build-NseUniverseJson
                    Send-JsonResponse -Stream $Stream -StatusCode 200 -JsonBody $UniverseJson
                } catch {
                    $Msg = $_.Exception.Message -replace '"', '\"'
                    Send-JsonResponse -Stream $Stream -StatusCode 502 -JsonBody "{`"error`":`"NSE universe fetch error: $Msg`"}"
                }
                continue
            }

            if ($Path -eq "/api/batch-charts" -and $Method -eq "POST") {
                $BodyObj = $Req.Body | ConvertFrom-Json
                $Symbols = @($BodyObj.symbols)
                $Range = if ($BodyObj.range) { [string]$BodyObj.range } else { "2y" }
                $Interval = if ($BodyObj.interval) { [string]$BodyObj.interval } else { "1d" }

                $ResultParts = New-Object System.Collections.Generic.List[string]
                $Jobs = New-Object System.Collections.Generic.List[object]

                foreach ($s in $Symbols) {
                    if ([string]::IsNullOrWhiteSpace($s)) { continue }
                    $CleanSym = $s.Trim().ToUpper()
                    if (-not ($CleanSym.StartsWith("^") -or $CleanSym.EndsWith(".NS") -or $CleanSym.EndsWith(".BO"))) {
                        $CleanSym = "$CleanSym.NS"
                    }
                    $CacheKey = "${CleanSym}|${Range}|${Interval}"
                    $Cached = $null
                    if ($ChartCache.TryGetValue($CacheKey, [ref]$Cached) -and (([DateTime]::UtcNow - $Cached.ts).TotalMinutes -lt 20)) {
                        $EscSym = $CleanSym -replace '"', '\"'
                        $ResultParts.Add("`"$EscSym`":$($Cached.raw)")
                    } else {
                        $PS = [powershell]::Create()
                        $PS.RunspacePool = $RunspacePool
                        [void]$PS.AddScript($BatchWorkerScript).AddArgument($CleanSym).AddArgument($Range).AddArgument($Interval)
                        $Handle = $PS.BeginInvoke()
                        $Jobs.Add(@{ ps = $PS; handle = $Handle; sym = $CleanSym; key = $CacheKey })
                    }
                }

                foreach ($job in $Jobs) {
                    try {
                        $Out = $job.ps.EndInvoke($job.handle)
                        $Item = $Out[0]
                        $EscSym = $job.sym -replace '"', '\"'
                        if ($Item.ok -and $Item.raw) {
                            $ChartCache[$job.key] = @{ ts = [DateTime]::UtcNow; raw = $Item.raw }
                            $ResultParts.Add("`"$EscSym`":$($Item.raw)")
                        } else {
                            $ErrEsc = ($Item.error -as [string]) -replace '"', '\"'
                            $ResultParts.Add("`"$EscSym`":{`"error`":`"$ErrEsc`"}")
                        }
                    } catch {
                        $EscSym = $job.sym -replace '"', '\"'
                        $ResultParts.Add("`"$EscSym`":{`"error`":`"Batch worker failed`"}")
                    } finally {
                        $job.ps.Dispose()
                    }
                }

                $JsonOut = "{`"results`":{" + ($ResultParts -join ",") + "}}"
                Send-JsonResponse -Stream $Stream -StatusCode 200 -JsonBody $JsonOut
                continue
            }

            if ($Path -eq "/api/search") {
                $Query = $Req.Query["q"]
                if ([string]::IsNullOrWhiteSpace($Query)) {
                    Send-JsonResponse -Stream $Stream -StatusCode 400 -JsonBody '{"error":"Missing query parameter q"}'
                    continue
                }
                $Encoded = [System.Uri]::EscapeDataString($Query.Trim())
                $YahooUrl = "https://query2.finance.yahoo.com/v1/finance/search?q=$Encoded&quotesCount=15&newsCount=0&enableFuzzyQuery=true&region=IN&lang=en-IN"
                try {
                    $Raw = Fetch-TextUrl -Url $YahooUrl -TimeoutSec 12
                    Send-JsonResponse -Stream $Stream -StatusCode 200 -JsonBody $Raw
                } catch {
                    $Msg = $_.Exception.Message -replace '"', '\"'
                    Send-JsonResponse -Stream $Stream -StatusCode 502 -JsonBody "{`"error`":`"Search upstream error: $Msg`"}"
                }
                continue
            }

            if ($Path -eq "/api/chart") {
                $Symbol = $Req.Query["symbol"]
                if ([string]::IsNullOrWhiteSpace($Symbol)) {
                    Send-JsonResponse -Stream $Stream -StatusCode 400 -JsonBody '{"error":"Missing symbol parameter"}'
                    continue
                }
                $Range = if ($Req.Query["range"]) { $Req.Query["range"] } else { "2y" }
                $Interval = if ($Req.Query["interval"]) { $Req.Query["interval"] } else { "1d" }

                try {
                    $Raw = Get-ChartRawCached -Symbol $Symbol -Range $Range -Interval $Interval -ForceRefresh ($Req.Query["refresh"] -eq "1")
                    Send-JsonResponse -Stream $Stream -StatusCode 200 -JsonBody $Raw
                } catch {
                    $Msg = $_.Exception.Message -replace '"', '\"'
                    Send-JsonResponse -Stream $Stream -StatusCode 502 -JsonBody "{`"error`":`"Chart upstream error: $Msg`"}"
                }
                continue
            }

            if ($Path -eq "/") { $Path = "/index.html" }

            $RelPath = $Path.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
            $FilePath = [System.IO.Path]::GetFullPath((Join-Path $RootDir $RelPath))

            if (-not $FilePath.StartsWith($RootDir, [System.StringComparison]::OrdinalIgnoreCase)) {
                Write-HttpResponse -Stream $Stream -StatusCode 403 -StatusText "Forbidden" -ContentType "text/plain" -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes("403 Forbidden"))
                continue
            }

            if (Test-Path $FilePath -PathType Leaf) {
                $Ext = [System.IO.Path]::GetExtension($FilePath).ToLower()
                $ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
                $Bytes = [System.IO.File]::ReadAllBytes($FilePath)
                Write-HttpResponse -Stream $Stream -StatusCode 200 -StatusText "OK" -ContentType $ContentType -BodyBytes $Bytes
            } else {
                Write-HttpResponse -Stream $Stream -StatusCode 404 -StatusText "Not Found" -ContentType "text/plain" -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes("404 Not Found"))
            }
        } catch {
            try {
                $ErrMsg = $_.Exception.Message -replace '"', '\"'
                Send-JsonResponse -Stream $Stream -StatusCode 500 -JsonBody "{`"error`":`"$ErrMsg`"}"
            } catch {}
        } finally {
            $Client.Close()
        }
    }
} finally {
    $RunspacePool.Close()
    $RunspacePool.Dispose()
    $Listener.Stop()
}
