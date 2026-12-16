variable "images" { type = object({ api = string, web = string, worker = string, gateway = string }) }
variable "google_access" {
  type = object({ client_id = string, owner = string })
  validation {
    condition     = can(regex("^[A-Za-z0-9_-]+[.]apps[.]googleusercontent[.]com$", var.google_access.client_id)) && endswith(var.google_access.owner, "@gmail.com")
    error_message = "Configure the Google Web client and verified owner with Set-HollyPlayAccess.ps1."
  }
}
variable "pairing_hostname" { type = string }
locals {
  access_files = { "library.json" = jsonencode(local.portal_library) }
}
resource "kubernetes_config_map_v1" "access" {
  metadata {
    name      = "hollygaming-access"
    namespace = var.namespace
    labels    = local.ui_labels
  }
  data = { "library.json" = module.publication.manifest }
}
resource "kubernetes_persistent_volume_claim_v1" "users" {
  metadata {
    name      = "hollygaming-users"
    namespace = var.namespace
    labels    = local.ui_labels
  }
  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = var.storage_class
    resources { requests = { storage = "256Mi" } }
  }
  wait_until_bound = false
  lifecycle { prevent_destroy = true }
}
