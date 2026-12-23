# Installs and starts floci-az, the Azure emulator, with the TLS Terraform needs. Usage: azure.ps1 [start|stop|status]
param([string]$Action = "start")
& "$PSScriptRoot\emulator.ps1" -Action $Action -Name imm_cloud_azure -Image floci/floci-az:0.20.0 -Port 4577 -HealthPath /_floci/tls-cert `
  -Environment "FLOCI_AZ_HOSTNAME=host.docker.internal", FLOCI_AZ_TLS_ENABLED=true
