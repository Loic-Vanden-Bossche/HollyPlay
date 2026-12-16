variable "images" {
  type = object({ api = string, web = string, worker = string, gateway = string })
  validation {
    condition     = alltrue([for image in values(var.images) : can(regex("^.+@sha256:[a-f0-9]{64}$", image))])
    error_message = "Pin each release image by digest."
  }
}
variable "google_access" { type = object({ client_id = string, owner = string }) }
resource "kubernetes_namespace_v1" "hollygaming" {
  metadata {
    name = "hollygaming"
    labels = {
      "app.kubernetes.io/name"       = "hollygaming"
      "app.kubernetes.io/managed-by" = "terraform"
    }
  }

  lifecycle {
    prevent_destroy = true
  }
}

module "app" {
  source           = "./app"
  images           = var.images
  google_access    = var.google_access
  pairing_hostname = var.admin_hostname

  namespace               = kubernetes_namespace_v1.hollygaming.metadata[0].name
  gaming_host_cidr        = var.gaming_host_cidr
  storage_class           = var.storage_class
  bootstrap_enabled       = !var.publish_https
  dualsense_enabled       = var.dualsense_enabled
  session_control_enabled = var.session_control_enabled
  wake_on_lan             = var.wake_on_lan
  admin_pairing_enabled   = var.admin_hostname != null
  portal_hostname         = var.hostname
}

module "domain" {
  source = "./domain"
  count  = var.publish_https ? 1 : 0

  depends_on = [module.app]

  namespace      = kubernetes_namespace_v1.hollygaming.metadata[0].name
  hostname       = var.hostname
  service_name   = module.app.ui_service.name
  service_port   = module.app.service_port
  ui_service     = module.app.ui_service
  admin_hostname = var.admin_hostname
  admin_service  = module.app.admin_service
}

output "url" {
  value = var.publish_https ? "https://${var.hostname}" : null
}

output "admin_url" {
  value = var.admin_hostname != null ? "https://${var.admin_hostname}" : null
}
