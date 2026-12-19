<#
.SYNOPSIS
Starts the complete AU Compass zero-cloud-credit local stack:
  - Local API Server (http://localhost:8000)
  - Customer Web App (http://localhost:5173)
  - Embeddable Shadow DOM Widget Demo (http://localhost:4173/demo.html)
#>

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

Write-Host "Starting AU Compass Local Stack (zero cloud credits required)..."

Start-Process -FilePath "powershell" -ArgumentList "-NoExit","-Command","cd '$root\local-server'; npm run dev"
Start-Process -FilePath "powershell" -ArgumentList "-NoExit","-Command","cd '$root\frontend'; npm run dev:host"
Start-Process -FilePath "powershell" -ArgumentList "-NoExit","-Command","cd '$root\widget'; node -e `"const http=require('http'),fs=require('fs'),path=require('path');http.createServer((req,res)=>{const u=req.url==='/'?'/demo.html':req.url.split('?')[0];const f=path.join(process.cwd(),u);if(!fs.existsSync(f)){res.writeHead(404);return res.end('Not found');}const ext=path.extname(f);res.writeHead(200,{'Content-Type':ext==='.html'?'text/html':ext==='.js'?'application/javascript':'application/octet-stream'});fs.createReadStream(f).pipe(res);}).listen(4173,'0.0.0.0',()=>console.log('Widget demo: http://localhost:4173/demo.html'));`""

Write-Host ""
Write-Host "Launched:"
Write-Host "  Backend API : http://localhost:8000/health"
Write-Host "  Frontend UI : http://localhost:5173/"
Write-Host "  Widget Demo : http://localhost:4173/demo.html"
