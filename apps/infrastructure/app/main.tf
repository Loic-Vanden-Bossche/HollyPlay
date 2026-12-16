terraform {
  required_providers {
    kubernetes = {
      source = "hashicorp/kubernetes"
    }
  }
}

variable "namespace" { type = string }
variable "gaming_host_cidr" { type = string }
variable "storage_class" { type = string }
variable "bootstrap_enabled" { type = bool }
variable "dualsense_enabled" { type = bool }
variable "session_control_enabled" { type = bool }
variable "wake_on_lan" {
  type = object({
    node        = string
    address     = string
    lan_address = string
    subnet      = string
    mac         = string
  })
}
variable "admin_pairing_enabled" { type = bool }
variable "portal_hostname" { type = string }

locals {
  name = "hollygaming"
  labels = {
    "app.kubernetes.io/name"       = local.name
    "app.kubernetes.io/component"  = "stream-gateway"
    "app.kubernetes.io/managed-by" = "terraform"
  }
  port = 8080
  config = jsonencode({
    web_server = {
      bind_address                    = "0.0.0.0:${local.port}"
      session_cookie_secure           = true
      first_login_create_admin        = var.bootstrap_enabled
      first_login_assign_global_hosts = false
    }
    webrtc    = { ice_servers = [] }
    moonlight = { pair_device_name = "HollyGaming-Gateway" }
  })
}

resource "kubernetes_config_map_v1" "gateway" {
  metadata {
    name      = "${local.name}-config"
    namespace = var.namespace
    labels    = local.labels
  }
  data = {
    "config.json"      = local.config
    "hollygaming.html" = templatefile("${local.web_dir}/gateway-entry.html", { portal_hostname = var.portal_hostname })
  }
}

resource "kubernetes_persistent_volume_claim_v1" "gateway" {
  metadata {
    name      = "${local.name}-gateway-data"
    namespace = var.namespace
    labels    = local.labels
  }
  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = var.storage_class
    resources {
      requests = { storage = "1Gi" }
    }
  }
  wait_until_bound = false

  lifecycle {
    prevent_destroy = true
  }
}

resource "kubernetes_deployment_v1" "gateway" {
  metadata {
    name      = local.name
    namespace = var.namespace
    labels    = local.labels
  }
  spec {
    replicas = 1
    strategy { type = "Recreate" }
    selector { match_labels = local.labels }
    template {
      metadata {
        labels = local.labels
        annotations = {
          "hollygaming/config-sha256" = sha256(jsonencode(kubernetes_config_map_v1.gateway.data))
        }
      }
      spec {
        automount_service_account_token = false
        security_context {
          fs_group        = 999
          run_as_user     = 999
          run_as_group    = 999
          run_as_non_root = true
          seccomp_profile { type = "RuntimeDefault" }
        }
        container {
          name  = "gateway"
          image = var.images.gateway
          port {
            name           = "http"
            container_port = local.port
          }
          security_context {
            allow_privilege_escalation = false
            read_only_root_filesystem  = true
            capabilities { drop = ["ALL"] }
          }
          resources {
            requests = { cpu = "100m", memory = "128Mi" }
            limits   = { cpu = "2", memory = "512Mi" }
          }
          readiness_probe {
            tcp_socket { port = local.port }
            period_seconds = 5
          }
          liveness_probe {
            tcp_socket { port = local.port }
            initial_delay_seconds = 10
            period_seconds        = 15
          }
          volume_mount {
            name       = "data"
            mount_path = "/moonlight-web/server"
          }
          volume_mount {
            name       = "config"
            mount_path = "/moonlight-web/server/config.json"
            sub_path   = "config.json"
            read_only  = true
          }
          volume_mount {
            name       = "config"
            mount_path = "/moonlight-web/static/hollygaming.html"
            sub_path   = "hollygaming.html"
            read_only  = true
          }
        }
        volume {
          name = "data"
          persistent_volume_claim {
            claim_name = kubernetes_persistent_volume_claim_v1.gateway.metadata[0].name
          }
        }
        volume {
          name = "config"
          config_map { name = kubernetes_config_map_v1.gateway.metadata[0].name }
        }
      }
    }
  }
}

resource "kubernetes_service_v1" "gateway" {
  metadata {
    name      = local.name
    namespace = var.namespace
    labels    = local.labels
  }
  spec {
    selector = local.labels
    # The gateway protocol carries credentials. Never forward it across nodes.
    internal_traffic_policy = "Local"
    port {
      name        = "http"
      port        = local.port
      target_port = "http"
    }
  }
}

resource "kubernetes_network_policy_v1" "gateway" {
  metadata {
    name      = local.name
    namespace = var.namespace
  }
  spec {
    pod_selector { match_labels = local.labels }
    policy_types = ["Ingress", "Egress"]


    ingress {
      from {
        pod_selector { match_labels = local.ui_labels }
      }
      ports {
        protocol = "TCP"
        port     = local.port
      }
    }

    egress {
      to {
        ip_block { cidr = var.gaming_host_cidr }
      }
      dynamic "ports" {
        for_each = toset(["TCP:47984", "TCP:47989", "TCP:48010", "UDP:47998", "UDP:47999",
        "UDP:48000", "UDP:48002", "UDP:48010"])
        content {
          protocol = split(":", ports.value)[0]
          port     = split(":", ports.value)[1]
        }
      }
    }
  }
}

output "service_name" { value = kubernetes_service_v1.gateway.metadata[0].name }
output "service_port" { value = local.port }
