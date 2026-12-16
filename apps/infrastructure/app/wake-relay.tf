locals {
  wake_port = 48147
  wake_name = "${local.name}-wake"
  wake_labels = merge(local.labels, {
    "app.kubernetes.io/component" = "wake-relay"
  })
}

resource "kubernetes_manifest" "wake_egress" {
  count = var.wake_on_lan != null ? 1 : 0

  manifest = {
    apiVersion = "cilium.io/v2"
    kind       = "CiliumNetworkPolicy"
    metadata = {
      name      = "${local.wake_name}-from-ui"
      namespace = var.namespace
    }
    spec = {
      endpointSelector = { matchLabels = local.ui_labels }
      egress = [{
        # Cilium gives its own node a host identity instead of matching an IP block.
        toEntities = ["host"]
        toPorts    = [{ ports = [{ port = tostring(local.wake_port), protocol = "TCP" }] }]
      }]
    }
  }
}

resource "kubernetes_deployment_v1" "wake" {
  count = var.wake_on_lan != null ? 1 : 0

  metadata {
    name      = local.wake_name
    namespace = var.namespace
    labels    = local.wake_labels
  }
  spec {
    replicas = 1
    strategy { type = "Recreate" }
    selector { match_labels = local.wake_labels }
    template {
      metadata {
        labels = local.wake_labels
      }
      spec {
        # Broadcast from the physical LAN interface, even when the gaming PC is offline.
        host_network                    = true
        automount_service_account_token = false
        node_selector                   = { "kubernetes.io/hostname" = var.wake_on_lan.node }
        security_context {
          fs_group        = 65534
          run_as_user     = 65534
          run_as_group    = 65534
          run_as_non_root = true
          seccomp_profile { type = "RuntimeDefault" }
        }
        volume {
          name = "relay-tls"
          secret {
            secret_name  = "hollyplay-wake-server"
            default_mode = "0440"
          }
        }
        container {
          name    = "wake"
          image   = var.images.worker
          command = ["python", "-BI", "/code/wake-relay.py"]
          dynamic "env" {
            for_each = {
              WAKE_BIND        = var.wake_on_lan.address
              WAKE_LAN_ADDRESS = var.wake_on_lan.lan_address
              WAKE_LAN         = var.wake_on_lan.subnet
              WAKE_HOST        = cidrhost(var.gaming_host_cidr, 0)
              WAKE_MAC         = lower(replace(var.wake_on_lan.mac, "/[:-]/", ""))
              WAKE_ORIGIN      = "https://${var.portal_hostname}"
              WAKE_PORT        = tostring(local.wake_port)
            }
            content {
              name  = env.key
              value = env.value
            }
          }
          volume_mount {
            name       = "relay-tls"
            mount_path = "/relay"
            read_only  = true
          }
          port {
            name           = "http"
            container_port = local.wake_port
          }
          security_context {
            allow_privilege_escalation = false
            read_only_root_filesystem  = true
            capabilities { drop = ["ALL"] }
          }
          resources {
            requests = { cpu = "5m", memory = "24Mi" }
            limits   = { cpu = "100m", memory = "64Mi" }
          }
          readiness_probe {
            exec {
              command = ["python", "-BI", "-c", "import os,socket; socket.create_connection((os.environ['WAKE_BIND'],int(os.environ['WAKE_PORT'])),1).close()"]
            }
            period_seconds = 3
          }
        }
      }
    }
  }
}
