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

variable "context" { type = string }
variable "namespace" { type = string }
variable "revision" { type = number }
variable "provider_keys" {
  type = object({
    TWITCH_CLIENT_ID     = string
    TWITCH_CLIENT_SECRET = string
    STEAMGRIDDB_KEY      = string
  })
  sensitive = true
  ephemeral = true
  validation {
    condition     = alltrue([for value in values(var.provider_keys) : length(trimspace(value)) >= 12])
    error_message = "All three provider fields are required."
  }
}

provider "kubernetes" {
  config_path    = pathexpand("~/.kube/config")
  config_context = var.context
}

resource "kubernetes_secret_v1" "catalog" {
  metadata {
    name      = "hollygaming-catalog-keys"
    namespace = var.namespace
    labels = {
      "app.kubernetes.io/managed-by" = "terraform"
      "app.kubernetes.io/name"       = "hollygaming"
    }
  }
  type             = "Opaque"
  data_wo          = var.provider_keys
  data_wo_revision = var.revision
  lifecycle {
    prevent_destroy = true
  }
}
