$ErrorActionPreference='Stop'
$root='http://127.0.0.1:45101/api'
$login=@{email=("test"+[guid]::NewGuid().ToString("N")+"@example.test");password=[guid]::NewGuid().ToString("N")}|ConvertTo-Json -Compress
$reg=curl.exe -fsS "$root/auth/register" -H "Content-Type: application/json" -d $login | ConvertFrom-Json
$session=curl.exe -fsS "$root/auth/login" -H "Content-Type: application/json" -d $login | ConvertFrom-Json
if (!$session.token){throw 'login failed'}
$auth="Authorization: Bearer "+$session.token
$body=@{items=@(@{invoiceNumber='00123456789012345678';date='20261201';amount='11.10'})}|ConvertTo-Json -Depth 4 -Compress
$batch=curl.exe -fsS "$root/batches" -H $auth -H "Content-Type: application/json" -d $body | ConvertFrom-Json
$task=curl.exe -fsS "$root/tasks/next" -H $auth | ConvertFrom-Json
if (!$task.id -or $task.batchId -ne $batch.batchId){throw 'claim failed'}
$answer=@{outcome="local fixture";detail="no external request"} | ConvertTo-Json -Compress
$result=curl.exe -fsS "$root/tasks/$($task.id)/result" -H $auth -H "Content-Type: application/json" -d $answer | ConvertFrom-Json
if ($result.status -ne 'done'){throw 'report failed'}
$zip=Join-Path $env:TEMP ("easyinvoice-"+[guid]::NewGuid()+".zip")
curl.exe -fsS "$root/package/$($batch.batchId)" -H $auth -o $zip
if($LASTEXITCODE -ne 0){throw 'zip failed'}
$archive=[IO.Compression.ZipFile]::OpenRead($zip)
try{
  $reader=[IO.StreamReader]::new($archive.GetEntry("results.json").Open())
  try{ $entry=$reader.ReadToEnd() | ConvertFrom-Json }finally{$reader.Dispose()}
  if ($entry.outcome -ne 'local fixture' -or $entry.id -ne $task.id){throw 'archive failed'}
  Write-Output "register -> login -> batch -> next -> result -> zip OK"
}finally{$archive.Dispose();Remove-Item -LiteralPath $zip}
