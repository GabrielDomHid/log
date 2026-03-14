$ports = @(3000,8080,8081)
foreach($p in $ports){
  $conns = Get-NetTCPConnection -LocalPort $p -ErrorAction SilentlyContinue
  if($conns){
    foreach($c in $conns){
      Write-Output "Killing PID $($c.OwningProcess) on port $p"
      try{ taskkill /PID $($c.OwningProcess) /F } catch { Write-Warning "Could not kill $($c.OwningProcess): $_" }
    }
  } else { Write-Output "No process on port $p" }
}
