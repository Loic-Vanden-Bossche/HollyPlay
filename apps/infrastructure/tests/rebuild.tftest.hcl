# Inputs come from the disposable copy created by Test-HollyPlayRebuild.ps1.
mock_provider "kubernetes" {}

run "site" {
  command = plan
  assert {
    condition     = var.publish_https ? output.url == "https://hollyplay.chbrx.com" && output.admin_url == "https://admin.hollyplay.chbrx.com" : output.url == null && output.admin_url == null
    error_message = "Private setup must not publish the gateway or administration."
  }
  assert {
    condition     = var.session_control_enabled && var.dualsense_enabled && (var.publish_https == (var.wake_on_lan != null))
    error_message = "Unexpected relay configuration."
  }
}
