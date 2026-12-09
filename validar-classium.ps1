<#
  Classium - conferencia antes do commit
  Uso (na pasta raiz do projeto, onde fica o package.json):
      powershell -ExecutionPolicy Bypass -File .\validar-classium.ps1
      powershell -ExecutionPolicy Bypass -File .\validar-classium.ps1 -Build   (tambem roda o build)
#>
param(
  [string]$Src = "src",
  [switch]$Build
)

$ErrorActionPreference = "Stop"
$root = (Get-Location).Path
$falhas = 0
$avisos = 0
function Ok($m)    { Write-Host "  [OK]    $m" -ForegroundColor Green }
function Falha($m) { Write-Host "  [FALTA] $m" -ForegroundColor Red; $script:falhas++ }
function Aviso($m) { Write-Host "  [AVISO] $m" -ForegroundColor Yellow; $script:avisos++ }

if (-not (Test-Path "package.json")) { Write-Host "Rode este script na pasta raiz do projeto (onde fica o package.json)." -ForegroundColor Red; exit 1 }
if (-not (Test-Path $Src)) { Write-Host "Pasta '$Src' nao encontrada. Use -Src com o nome certo." -ForegroundColor Red; exit 1 }

# ---------------------------------------------------------------
Write-Host "`n1. Arquivos que precisam existir" -ForegroundColor Cyan
$esperados = @(
  "server.ts",
  "server/asaasRoutes.ts",
  "$Src/App.tsx",
  "$Src/navigation/portalNav.ts",
  "$Src/utils/printElement.ts",
  "$Src/services/conductRoutineRadarService.ts",
  "$Src/services/platformAdmin.service.ts",
  "$Src/services/whatsapp/clarixzapService.ts",
  "$Src/services/whatsapp/whatsappEmMassa.ts",
  "$Src/services/activities/activities.service.ts",
  "$Src/services/activities/activityReview.service.ts",
  "$Src/components/LandingPage.tsx",
  "$Src/components/DashboardTab.tsx",
  "$Src/components/ProfessorDashboard.tsx",
  "$Src/components/EducaStudio.tsx",
  "$Src/components/FamilyDashboard.tsx",
  "$Src/components/AdminDashboard.tsx",
  "$Src/components/professor/StudentDossierModal.tsx",
  "$Src/components/professor/TeacherWeeklyGrid.tsx",
  "$Src/components/family/StudentClassScheduleTab.tsx",
  "$Src/components/family/EncontrarEspecialistaTab.tsx",
  "$Src/components/family/RoutineRadarTab.tsx",
  "$Src/components/gestor/ApoioInfraestrutura.tsx",
  "$Src/components/admin/AdminEstudantes.tsx",
  "$Src/components/admin/AdminComunicacao.tsx",
  "$Src/components/admin/TeacherSubstitutionsTab.tsx",
  "$Src/components/admin/PedagogicalAttendanceReportModal.tsx",
  "$Src/components/admin/PedagogaReportsCenter.tsx",
  "$Src/components/admin/AdminPedagogico.tsx",
  "$Src/components/admin/AtividadesProvasTab.tsx",
  "$Src/components/admin/RadarDisciplinarTab.tsx",
  "$Src/components/admin/communication/AssinaturasTab.tsx",
  "$Src/components/admin/communication/ConvocacoesTab.tsx",
  "$Src/components/admin/communication/InformativosTab.tsx",
  "$Src/components/admin/communication/ComunicadoUrgenteTab.tsx",
  "$Src/components/admin/communication/WhatsAppMassa.tsx",
  "$Src/components/partners/PartnerSignupForm.tsx",
  "$Src/components/partners/PartnerSignupCta.tsx",
  "$Src/components/partners/PartnerShowcase.tsx",
  "$Src/components/partners/PartnerSelfService.tsx",
  "$Src/components/platform/PlatformAdminPanel.tsx",
  "$Src/components/platform/AdminUi.tsx",
  "$Src/components/platform/AdminSchoolsSection.tsx",
  "$Src/components/platform/AdminPartnersSection.tsx",
  "$Src/components/platform/AdminPlansSection.tsx",
  "$Src/components/platform/AdminFinanceSection.tsx",
  "$Src/components/platform/AdminSecuritySection.tsx"
)
foreach ($f in $esperados) { if (Test-Path $f) { Ok $f } else { Falha $f } }

# ---------------------------------------------------------------
Write-Host "`n2. Arquivos sem extensao (quebram o build, como o scheduleEngine)" -ForegroundColor Cyan
$semExt = Get-ChildItem -Path $Src, "server" -Recurse -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Extension -eq "" -and $_.FullName -notmatch "node_modules" }
if ($semExt) { $semExt | ForEach-Object { Falha ("sem extensao: " + $_.FullName.Replace($root + "\", "")) } } else { Ok "nenhum arquivo sem extensao" }

# arquivos .txt esquecidos com nome de componente
$txt = Get-ChildItem -Path $Src -Recurse -File -Filter "*.txt" -ErrorAction SilentlyContinue
if ($txt) { $txt | ForEach-Object { Aviso ("arquivo .txt dentro do codigo: " + $_.FullName.Replace($root + "\", "")) } }

# ---------------------------------------------------------------
Write-Host "`n3. Imports dos arquivos novos e alterados" -ForegroundColor Cyan
$pkg = Get-Content "package.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$deps = @()
foreach ($sec in @("dependencies", "devDependencies", "peerDependencies")) {
  if ($pkg.$sec) { $deps += $pkg.$sec.PSObject.Properties.Name }
}
$nodeBuiltins = @("crypto", "fs", "path", "url", "http", "https", "os", "stream", "util", "events", "child_process", "zlib", "buffer")

function Resolver($dir, $spec) {
  $base = [System.IO.Path]::GetFullPath((Join-Path $dir $spec))
  foreach ($c in @($base, "$base.ts", "$base.tsx", "$base.js", "$base.jsx", "$base/index.ts", "$base/index.tsx", "$base/index.js")) {
    if ((Test-Path $c -PathType Leaf)) { return $c }
  }
  return $null
}

$importRegex = '(?ms)^\s*import\s+(type\s+)?(?<clause>[^;]*?)\s+from\s+[''"](?<spec>[^''"]+)[''"]|^\s*import\s+[''"](?<spec2>[^''"]+)[''"]'
foreach ($f in $esperados) {
  if (-not (Test-Path $f)) { continue }
  $code = Get-Content $f -Raw -Encoding UTF8
  $dir = Split-Path (Resolve-Path $f).Path -Parent
  $erros = @()
  foreach ($m in [regex]::Matches($code, $importRegex)) {
    $spec = if ($m.Groups["spec"].Success) { $m.Groups["spec"].Value } else { $m.Groups["spec2"].Value }
    $clause = $m.Groups["clause"].Value
    if ($spec.StartsWith(".")) {
      $alvo = Resolver $dir $spec
      if (-not $alvo) { $erros += "nao encontrado: '$spec'"; continue }
      # nomes importados existem no arquivo de destino?
      if ($clause -match '\{([^}]*)\}') {
        $alvoCode = Get-Content $alvo -Raw -Encoding UTF8
        foreach ($n in ($Matches[1] -split ",")) {
          $nome = ($n.Trim() -replace '^type\s+', '' -split '\s+as\s+')[0].Trim()
          if (-not $nome) { continue }
          $padrao = "export\s+(default\s+)?(async\s+)?(function|const|let|class|interface|type|enum)\s+$nome\b|export\s*\{[^}]*\b$nome\b|export\s+\*"
          if ($alvoCode -notmatch $padrao) { $erros += "'$nome' nao existe em '$spec'" }
        }
      }
    } elseif (-not $spec.StartsWith("node:")) {
      $raiz = if ($spec.StartsWith("@")) { ($spec -split "/")[0..1] -join "/" } else { ($spec -split "/")[0] }
      if (($deps -notcontains $raiz) -and ($nodeBuiltins -notcontains $raiz)) { $erros += "pacote '$raiz' nao esta no package.json" }
    }
  }
  if ($erros.Count -eq 0) { Ok $f } else { foreach ($e in $erros) { Falha "$f -> $e" } }
}

# ---------------------------------------------------------------
Write-Host "`n4. Arquivos SQL (rodar no SQL Editor; no git e opcional)" -ForegroundColor Cyan
foreach ($n in 27..33) {
  $sql = Get-ChildItem -Path $root -Recurse -File -Filter "*parte$n*.sql" -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch "node_modules" } | Select-Object -First 1
  if ($sql) { Ok ("parte $n : " + $sql.FullName.Replace($root + "\", "")) } else { Aviso "parte $n nao esta no projeto (tudo bem se ja rodou no SQL Editor)" }
}

# ---------------------------------------------------------------
Write-Host "`n5. Variaveis do Asaas (.env local, so para conferir)" -ForegroundColor Cyan
$envTxt = if (Test-Path ".env") { Get-Content ".env" -Raw } else { "" }
foreach ($v in @("ASAAS_API_KEY", "ASAAS_ENV", "ASAAS_WEBHOOK_TOKEN", "SUPABASE_SERVICE_ROLE_KEY")) {
  if ($envTxt -match "(?m)^\s*$v\s*=") { Ok "$v no .env" } else { Aviso "$v nao esta no .env local (precisa estar no Coolify)" }
}
if ((Test-Path ".gitignore") -and ((Get-Content ".gitignore" -Raw) -match "(?m)^\.env")) { Ok ".env esta no .gitignore" } else { Aviso "confira se o .env esta no .gitignore (nao mande chaves para o git)" }

# ---------------------------------------------------------------
if ($Build) {
  Write-Host "`n6. Build" -ForegroundColor Cyan
  $cmd = if (Get-Command bun -ErrorAction SilentlyContinue) { "bun" } else { "npm" }
  & $cmd run build
  if ($LASTEXITCODE -eq 0) { Ok "build passou" } else { Falha "build falhou (veja as mensagens acima)" }
}

# ---------------------------------------------------------------
Write-Host "`n7. O que vai para o git" -ForegroundColor Cyan
if (Get-Command git -ErrorAction SilentlyContinue) { git status --short } else { Aviso "git nao encontrado no terminal" }

Write-Host ""
if ($falhas -eq 0) {
  Write-Host "Tudo certo: $avisos aviso(s), nenhuma falta. Pode fazer o commit." -ForegroundColor Green
  exit 0
} else {
  Write-Host "$falhas problema(s) para corrigir antes do commit ($avisos aviso(s))." -ForegroundColor Red
  exit 1
}