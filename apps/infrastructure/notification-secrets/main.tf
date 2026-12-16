# Isolated from routine app plans. The values are required only on creation or rotation.
terraform {
  required_version = ">= 1.15.8"
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.2.1"
    }
  }
}

variable "keys" {
  type = object({
    DESKTOP_KEY   = string
    VAPID_PUBLIC  = string
    VAPID_PRIVATE = string
  })
  sensitive = true
  ephemeral = true
}

provider "kubernetes" {
  config_path    = pathexpand("~/.kube/config")
  config_context = "kubernetes-admin@kubernetes"
}

resource "kubernetes_secret_v1" "notifications" {
  metadata {
    name      = "hollyplay-notifications"
    namespace = "hollygaming"
    labels = {
      "app.kubernetes.io/managed-by" = "terraform"
      "app.kubernetes.io/name"       = "hollygaming"
    }
  }
  type             = "Opaque"
  data_wo          = var.keys
  data_wo_revision = 1
  lifecycle {
    prevent_destroy = true
  }
}
