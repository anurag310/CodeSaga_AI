param([string]$BaseUrl = 'http://localhost:5200')
$ErrorActionPreference = 'Stop'
$BaseUrl = $BaseUrl.TrimEnd('/')
$passed = 0

function Assert([bool]$condition, [string]$message) {
  if (-not $condition) { throw "FAIL: $message" }
  $script:passed++
  Write-Host "PASS: $message" -ForegroundColor Green
}

function Get-Status([scriptblock]$request) {
  try { return [int](& $request).StatusCode }
  catch {
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode) { return [int]$_.Exception.Response.StatusCode }
    throw
  }
}

$health = Invoke-RestMethod "$BaseUrl/api/health"
Assert ($health.status -eq 'ok') 'health endpoint responds'
$session = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/auth/demo" -ContentType 'application/json' -Body '{}'
Assert (-not [string]::IsNullOrWhiteSpace($session.accessToken)) 'development demo sign-in returns a JWT'
$headers = @{ Authorization = "Bearer $($session.accessToken)" }
$repositories = Invoke-RestMethod -Uri "$BaseUrl/api/repositories" -Headers $headers
Assert ($repositories.Count -ge 1) 'repository list returns workspace data'
$summary = Invoke-RestMethod -Uri "$BaseUrl/api/dashboard/summary" -Headers $headers
Assert ($summary.repositories -eq $repositories.Count) 'dashboard summary matches repository list'
$sample = $repositories | Where-Object { $_.name -eq 'acme-platform' } | Select-Object -First 1
Assert ($null -ne $sample) 'seed repository is present'
$detail = Invoke-RestMethod -Uri "$BaseUrl/api/repositories/$($sample.id)" -Headers $headers
Assert ($detail.repository.name -eq 'acme-platform') 'repository detail serializes without duplicate JSON fields'
$endpoints = Invoke-RestMethod -Uri "$BaseUrl/api/repositories/$($sample.id)/endpoints" -Headers $headers
Assert ($endpoints.Count -ge 1) 'seed repository endpoints are readable'
$tables = Invoke-RestMethod -Uri "$BaseUrl/api/repositories/$($sample.id)/tables" -Headers $headers
Assert ($tables.Count -ge 1) 'seed database schema is readable'
$plans = Invoke-RestMethod -Uri "$BaseUrl/api/billing/plans" -Headers $headers
$planIds = @($plans | Select-Object -ExpandProperty id)
Assert (($planIds -contains 'starter') -and ($planIds -contains 'pro') -and ($planIds -contains 'team') -and ($planIds -contains 'enterprise')) 'configured billing plans are listed'
$unauthorized = Get-Status { Invoke-WebRequest -Uri "$BaseUrl/api/repositories" -SkipHttpErrorCheck }
Assert ($unauthorized -eq 401) 'repository access requires authentication'
$invalidRepo = Get-Status { Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/repositories" -Headers $headers -ContentType 'application/json' -Body '{"name":"","url":""}' -SkipHttpErrorCheck }
Assert ($invalidRepo -eq 400) 'repository input validation rejects an empty name'
$invalidInvite = Get-Status { Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/team/invites" -Headers $headers -ContentType 'application/json' -Body '{"email":"not-an-email","role":"Developer"}' -SkipHttpErrorCheck }
Assert ($invalidInvite -eq 400) 'team invite validation rejects malformed email'
$invalidArtifact = Get-Status { Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/repositories/$($sample.id)/artifacts" -Headers $headers -ContentType 'application/json' -Body '{"kind":"unknown"}' -SkipHttpErrorCheck }
Assert ($invalidArtifact -eq 400) 'artifact validation rejects unsupported kinds'
$missingDiffRepo = Get-Status { Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/pr-review" -Headers $headers -ContentType 'text/plain' -Body 'diff --git a/x b/x' -SkipHttpErrorCheck }
Assert ($missingDiffRepo -eq 400) 'PR review requires a workspace repository context'
# Use an isolated fixture account so its repository quota is independent of seeded demo data.
$qaEmail = 'codesage-smoke@codesage.local'
$qaPassword = 'CodeSage-Smoke-Only-2026!'
$loginStatus = Get-Status { Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/auth/login" -ContentType 'application/json' -Body (@{ email = $qaEmail; password = $qaPassword } | ConvertTo-Json) -SkipHttpErrorCheck }
if ($loginStatus -eq 200) {
  $qaSession = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/auth/login" -ContentType 'application/json' -Body (@{ email = $qaEmail; password = $qaPassword } | ConvertTo-Json)
} elseif ($loginStatus -eq 401) {
  $qaSession = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/auth/register" -ContentType 'application/json' -Body (@{ name = 'CodeSage Smoke'; email = $qaEmail; password = $qaPassword } | ConvertTo-Json)
} else { throw "Could not prepare isolated API smoke account (HTTP $loginStatus)." }
$writeHeaders = @{ Authorization = "Bearer $($qaSession.accessToken)" }
# Exercise write paths in a disposable repository, then remove it even if a later assertion fails.
$workRepo = $null
$tempRoot = Join-Path $env:TEMP ("codesage-qa-" + [Guid]::NewGuid().ToString('N'))
$localStorageRoot = Join-Path $PSScriptRoot '..\backend\CodeSage.Api\data\uploads'
$baseUri = [Uri]$BaseUrl
$localAppSettings = Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\backend\CodeSage.Api\appsettings.json') -Raw | ConvertFrom-Json
$localApiStorage = $baseUri.IsLoopback -and [string]::IsNullOrWhiteSpace($env:Storage__Path) -and $localAppSettings.Storage.Path -eq './data/uploads'
$uploadsBefore = @()
if ($localApiStorage -and (Test-Path $localStorageRoot)) { $uploadsBefore = @(Get-ChildItem -LiteralPath $localStorageRoot -Directory | Select-Object -ExpandProperty Name) }
$uploadedSourceDirectory = $null
$staleCloneRepo = $null
$legacyClonePath = $null
New-Item -ItemType Directory -Path $tempRoot | Out-Null
try {
  if ($localApiStorage) {
    $staleCloneRepo = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/repositories" -Headers $writeHeaders -ContentType 'application/json' -Body (@{ name = 'qa-stale-clone-regression'; url = 'https://127.0.0.1/codesage/blocked.git' } | ConvertTo-Json)
    $ownerFolderName = $qaSession.user.id.Replace('-', '')
    $cloneRepositoryFolderName = $staleCloneRepo.id.Replace('-', '')
    $legacyClonePath = Join-Path (Join-Path $localStorageRoot $ownerFolderName) $cloneRepositoryFolderName
    New-Item -ItemType Directory -Path $legacyClonePath -Force | Out-Null
    Set-Content -LiteralPath (Join-Path $legacyClonePath 'stale-clone.txt') -Value 'left by an earlier clone attempt'
    $cloneAttempt = Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/repositories/$($staleCloneRepo.id)/analyze" -Headers $writeHeaders -SkipHttpErrorCheck
    $cloneError = $cloneAttempt.Content | ConvertFrom-Json
    Assert ($cloneAttempt.StatusCode -eq 400 -and $cloneError.error -like '*public IP addresses*' -and $cloneError.error -notlike '*destination path*already exists*') 'clone retry clears a stale deterministic destination before validation'
    Assert (-not (Test-Path $legacyClonePath)) 'clone retry removes only the stale repository directory'
    $staleDeleteStatus = Get-Status { Invoke-WebRequest -Method Delete -Uri "$BaseUrl/api/repositories/$($staleCloneRepo.id)" -Headers $writeHeaders -SkipHttpErrorCheck }
    Assert ($staleDeleteStatus -eq 204) 'stale-clone regression repository is cleaned up'
    $staleCloneRepo = $null
  }
  $sourceRoot = Join-Path $tempRoot 'source'
  New-Item -ItemType Directory -Path $sourceRoot | Out-Null
  Set-Content -Path (Join-Path $sourceRoot 'PaymentController.cs') -Value 'public class PaymentController { public string CreatePayment() => "ok"; }'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zipPath = Join-Path $tempRoot 'sample.zip'
  [System.IO.Compression.ZipFile]::CreateFromDirectory($sourceRoot, $zipPath)
  $uploaded = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/repositories/upload" -Headers $writeHeaders -Form @{ file = Get-Item $zipPath; name = 'qa-upload-regression' }
  $workRepo = $uploaded.id
  if ($localApiStorage) { $uploadedSourceDirectory = Get-ChildItem -LiteralPath $localStorageRoot -Directory | Where-Object { $_.Name -notin $uploadsBefore } | Select-Object -First 1 }
  Assert ($uploaded.status -eq 'Connected') 'ZIP upload creates a connected repository'
  $analysis = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/repositories/$workRepo/analyze" -Headers $writeHeaders
  Assert ($analysis.status -eq 'Analyzed' -and $analysis.fileCount -ge 1) 'analysis indexes uploaded source files'
  $chat = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/repositories/$workRepo/chat" -Headers $writeHeaders -ContentType 'application/json' -Body '{"message":"Explain payment flow","threadId":"qa"}'
  Assert (-not [string]::IsNullOrWhiteSpace($chat.answer)) 'repository chat returns an answer'
  $history = Invoke-RestMethod -Uri "$BaseUrl/api/repositories/$workRepo/chat?threadId=qa" -Headers $writeHeaders
  Assert ($history.Count -eq 2) 'chat history persists both sides of the exchange'
  $artifact = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/repositories/$workRepo/artifacts" -Headers $writeHeaders -ContentType 'application/json' -Body '{"kind":"tests"}'
  Assert ($artifact.repositoryId -eq $workRepo) 'test generation persists a repository-scoped artifact'
  $diffHeaders = $writeHeaders.Clone(); $diffHeaders['X-Repository-Id'] = $workRepo
  $review = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/pr-review" -Headers $diffHeaders -ContentType 'text/plain' -Body 'diff --git a/PaymentController.cs b/PaymentController.cs'
  Assert ($review.repositoryId -eq $workRepo -and $review.kind -eq 'pr-review') 'PR review persists in the selected repository'

  $invalidZip = Join-Path $tempRoot 'invalid.zip'
  Set-Content -Path $invalidZip -Value 'not a zip archive'
  $before = (Invoke-RestMethod -Uri "$BaseUrl/api/repositories" -Headers $writeHeaders).Count
  $badUpload = Get-Status { Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/repositories/upload" -Headers $writeHeaders -Form @{ file = Get-Item $invalidZip; name = 'qa-invalid-zip' } -SkipHttpErrorCheck }
  $after = (Invoke-RestMethod -Uri "$BaseUrl/api/repositories" -Headers $writeHeaders).Count
  Assert ($badUpload -eq 400 -and $after -eq $before) 'invalid ZIP upload is rejected without leaving a repository row'
  $deleteStatus = Get-Status { Invoke-WebRequest -Method Delete -Uri "$BaseUrl/api/repositories/$workRepo" -Headers $writeHeaders -SkipHttpErrorCheck }
  Assert ($deleteStatus -eq 204) 'repository owner can disconnect an uploaded repository'
  $workRepo = $null
  $missingDeletedRepo = Get-Status { Invoke-WebRequest -Uri "$BaseUrl/api/repositories/$($uploaded.id)" -Headers $writeHeaders -SkipHttpErrorCheck }
  Assert ($missingDeletedRepo -eq 404) 'disconnected repository is no longer accessible'
  if ($uploadedSourceDirectory) { Assert (-not (Test-Path $uploadedSourceDirectory.FullName)) 'repository deletion removes uploaded source files from local storage' }
  $rateLimitStatuses = @()
  for ($attempt = 0; $attempt -lt 12; $attempt++) {
    $rateLimitStatuses += Get-Status { Invoke-WebRequest -Method Post -Uri "$BaseUrl/api/auth/login" -ContentType 'application/json' -Body '{"email":"invalid@example.test","password":"wrong-password"}' -SkipHttpErrorCheck }
  }
  Assert ($rateLimitStatuses -contains 429) 'authentication requests are throttled after repeated attempts'
} finally {
  if ($workRepo) { Invoke-WebRequest -Method Delete -Uri "$BaseUrl/api/repositories/$workRepo" -Headers $writeHeaders -SkipHttpErrorCheck | Out-Null }
  if ($staleCloneRepo) { Invoke-WebRequest -Method Delete -Uri "$BaseUrl/api/repositories/$($staleCloneRepo.id)" -Headers $writeHeaders -SkipHttpErrorCheck | Out-Null }
  if ($legacyClonePath -and (Test-Path $legacyClonePath)) { Remove-Item -LiteralPath $legacyClonePath -Recurse -Force }
  Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host "`n$passed API regression checks passed." -ForegroundColor Cyan
