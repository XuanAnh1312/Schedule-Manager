param([string]$TestDatabase = 'ScheduleManager_MocA_Test_20261031', [string]$SqlServer = '.\SQLEXPRESS')
$ErrorActionPreference = 'Stop'
# Optional SQL admin authentication, useful for Docker/remote SQL Server.
# Keep the password in SM_SQL_ADMIN_PASSWORD, never in command arguments or logs.
$sqlAuth = @('-E')
if ($env:SM_SQL_ADMIN_USER) {
    if (-not $env:SM_SQL_ADMIN_PASSWORD) { throw 'Set SM_SQL_ADMIN_PASSWORD for SQL admin authentication' }
    $sqlAuth = @('-U', $env:SM_SQL_ADMIN_USER)
}
function Invoke-QaSql([string]$Database, [string]$Query) {
    $previousPassword=$env:SQLCMDPASSWORD
    try {
        if($env:SM_SQL_ADMIN_USER){$env:SQLCMDPASSWORD=$env:SM_SQL_ADMIN_PASSWORD}
        & sqlcmd -S $SqlServer @sqlAuth -C -b -d $Database -Q $Query
        if($LASTEXITCODE -ne 0){throw 'SQL administration failed; check server and admin access'}
    } finally {$env:SQLCMDPASSWORD=$previousPassword}
}
if ($TestDatabase -notmatch '^ScheduleManager_MocA_Test_[A-Za-z0-9_]+$') { throw 'Only a dedicated MocA test database is allowed' }
New-Item -ItemType Directory -Force .local-test | Out-Null
$settings = @{}
Get-Content -LiteralPath '.env' | ForEach-Object {
    if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)$') { $settings[$matches[1].Trim()] = $matches[2].Trim() }
}
$loginName = $settings['spring.datasource.username']
$loginName = if($loginName) { $loginName } else { $settings['DB_USERNAME'] }
if (-not $loginName) { throw 'Missing datasource username in .env' }
$escapedLogin = $loginName.Replace(']', ']]')
$sql = "IF DB_ID(N'$testDatabase') IS NULL CREATE DATABASE [$testDatabase];"
Invoke-QaSql 'master' $sql
$sql = "IF IS_SRVROLEMEMBER('sysadmin',N'"+$loginName.Replace("'", "''")+"')<>1 BEGIN IF USER_ID(N'" + $loginName.Replace("'", "''") + "') IS NULL CREATE USER [$escapedLogin] FOR LOGIN [$escapedLogin]; ALTER ROLE db_owner ADD MEMBER [$escapedLogin]; END"
Invoke-QaSql $testDatabase $sql
$testUrl = $settings['spring.datasource.url']
if (-not $testUrl) {
    $dbHost = if($settings['DB_HOST']) { $settings['DB_HOST'] } else { 'localhost' }
    $dbPort = if($settings['DB_PORT']) { $settings['DB_PORT'] } else { '1433' }
    $testUrl="jdbc:sqlserver://${dbHost}:${dbPort};encrypt=true;trustServerCertificate=true"
}
if ($testUrl -match '(?i)databaseName=') { $testUrl = $testUrl -replace '(?i)databaseName=[^;]*', "databaseName=$testDatabase" }
else { $testUrl += ";databaseName=$testDatabase" }
$dbPassword = if($settings['spring.datasource.password']) { $settings['spring.datasource.password'] } else { $settings['DB_PASSWORD'] }
$config = @(
    "spring.datasource.url=$testUrl",
    "spring.datasource.username=$loginName",
    "spring.datasource.password=$dbPassword",
    'server.port=8082',
    'app.scheduling.enabled=false',
    'logging.level.root=WARN'
)
[System.IO.File]::WriteAllLines((Join-Path (Get-Location) '.local-test/application-testdb.properties'), $config, [System.Text.UTF8Encoding]::new($false))
Write-Output "Isolated database ready: $testDatabase"
