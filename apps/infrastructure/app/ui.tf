locals {
  relay_tls            = var.session_control_enabled || var.dualsense_enabled || var.wake_on_lan != null
  web_dir              = "${path.module}/../../web/public"
  worker_dir           = "${path.module}/../../worker"
  ui_name              = "${local.name}-ui"
  ui_labels            = merge(local.labels, { "app.kubernetes.io/component" = "browser-ui" })
  dualsense_port       = 48144
  session_control_port = 48146
  admin_port           = 8081

  library_dir   = "${path.root}/../../.local/library"
  library       = jsondecode(try(file("${local.library_dir}/library.json"), "[]"))
  localized_art = jsondecode(try(file("${local.library_dir}/i18n/variants.json"), "{}"))
  descriptions  = jsondecode(file("${local.worker_dir}/catalog-fr.json"))
  # Localization stays inside the authenticated catalog. No translated titles enter Sunshine.
  portal_library = [for game in local.library : merge(game, {
    originalCover = game.cover
    translations  = try(local.descriptions[game.id], {})
    artwork       = try(local.localized_art[game.id], {})
  })]
  images = { for game in local.library : game.id => compact([game.hero, game.cover, game.logo]) }
  # Keep the original launcher assets stable. Batch the smaller browsing-only images by ID.
  archive_ids     = sort([for game in local.library : game.id if !game.playable && length(local.images[game.id]) > 0])
  localized_files = toset(flatten([for game in local.portal_library : [for variant in game.artwork : values(variant)]]))
  artwork_groups = merge(
    { for file in local.localized_files : "locale-${replace(file, ".", "-")}" => [file] },
    { for game in local.library : game.id => local.images[game.id] if game.playable },
    { for i, ids in chunklist(local.archive_ids, 3) : "archive-${i}" => flatten([for id in ids : local.images[id]]) }
  )
  encoded_art = { for filename in toset(flatten(values(local.artwork_groups))) : filename => filebase64("${local.library_dir}/${contains(local.localized_files, filename) ? "i18n/" : ""}${filename}") }
  artwork     = module.publication.groups
}

module "publication" {
  source = "./publication"
  groups = local.artwork_groups
  # Count decoded bytes, including the final partial base64 block.
  sizes    = { for k, v in local.encoded_art : k => length(v) / 4 * 3 - (endswith(v, "==") ? 2 : endswith(v, "=") ? 1 : 0) }
  manifest = local.access_files["library.json"]
}

resource "kubernetes_config_map_v1" "artwork" {
  for_each = local.artwork
  metadata {
    name      = "${local.ui_name}-art-${each.key}"
    namespace = var.namespace
    labels    = local.ui_labels
  }
  binary_data = { for filename in each.value : filename => local.encoded_art[filename] }
}

resource "kubernetes_persistent_volume_claim_v1" "history" {
  metadata {
    name      = "${local.ui_name}-history"
    namespace = var.namespace
    labels    = local.ui_labels
  }
  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = var.storage_class
    resources {
      requests = { storage = "16Mi" }
    }
  }
  wait_until_bound = false
  lifecycle { prevent_destroy = true }
}

resource "kubernetes_config_map_v1" "ui" {
  lifecycle {
    precondition {
      condition     = length(local.library) > 0
      error_message = "Export the approved catalog with scripts/Export-HollyPlayLibrary.ps1 before deploying the portal."
    }
  }
  metadata {
    name      = local.ui_name
    namespace = var.namespace
    labels    = local.ui_labels
  }
  data = merge({ "nginx.conf" = templatefile("${path.module}/ui-nginx.conf", {
    dualsense_enabled       = var.dualsense_enabled
    session_control_enabled = var.session_control_enabled
    wake_relay_address      = try(var.wake_on_lan.address, null)
    wake_port               = local.wake_port
    portal_hostname         = var.portal_hostname
    gateway                 = kubernetes_service_v1.gateway.spec[0].cluster_ip
    host                    = cidrhost(var.gaming_host_cidr, 0)
    port                    = local.dualsense_port
    session_port            = local.session_control_port
    admin_pairing_enabled   = var.admin_pairing_enabled
    admin_port              = local.admin_port
    }) }, {
    for filename in ["hollygaming.html", "stream.html", "admin-pair.html"] :
    filename => templatefile("${local.web_dir}/${filename}", {
      dualsense_enabled       = var.dualsense_enabled
      session_control_enabled = var.session_control_enabled
      wake_on_lan_enabled     = var.wake_on_lan != null
      portal_hostname         = var.portal_hostname
    })
  })
}

resource "kubernetes_deployment_v1" "ui" {
  metadata {
    name      = local.ui_name
    namespace = var.namespace
    labels    = local.ui_labels
  }
  spec {
    replicas = 1
    strategy { type = "Recreate" }
    selector { match_labels = local.ui_labels }
    template {
      metadata {
        labels      = local.ui_labels
        annotations = { "hollygaming/access-sha256" = sha256(jsonencode(local.access_files)), "hollygaming/ui-sha256" = sha256(jsonencode(kubernetes_config_map_v1.ui.data)) }
      }
      spec {
        automount_service_account_token  = false
        termination_grace_period_seconds = 6
        affinity {
          pod_affinity {
            required_during_scheduling_ignored_during_execution {
              label_selector { match_labels = local.labels }
              topology_key = "kubernetes.io/hostname"
            }
          }
        }
        security_context {
          run_as_user     = 101
          run_as_group    = 101
          run_as_non_root = true
          fs_group        = 101
          seccomp_profile { type = "RuntimeDefault" }
        }
        container {
          name  = "access"
          image = var.images.api
          env {
            name = "DATABASE_URL"
            value_from {
              secret_key_ref {
                name = "hollyplay-postgres"
                key  = "DATABASE_URL"
              }
            }
          }
          dynamic "env" {
            for_each = {
              CLIENT      = var.google_access.client_id
              OWNER       = var.google_access.owner
              ORIGIN      = "https://${var.portal_hostname}"
              PAIR_ORIGIN = var.admin_pairing_enabled ? "https://${var.pairing_hostname}" : ""
              GATEWAY     = "http://${kubernetes_service_v1.gateway.spec[0].cluster_ip}:8080"
              RELAY       = "http://127.0.0.1:8095"
              CONTROL     = "http://127.0.0.1:8094"
            }
            content {
              name  = env.key
              value = env.value
            }
          }
          dynamic "env" {
            for_each = toset(["SESSION_KEY", "PLAYER", "PASSWORD"])
            content {
              name = env.value
              value_from {
                secret_key_ref {
                  name = env.value == "SESSION_KEY" ? "hollygaming-session-control" : "hollygaming-access-keys"
                  key  = env.value == "SESSION_KEY" ? "key" : env.value
                }
              }
            }
          }
          dynamic "env" {
            for_each = toset(["VAPID_PUBLIC", "VAPID_PRIVATE", "DESKTOP_KEY"])
            content {
              name = env.value
              value_from {
                secret_key_ref {
                  name = "hollyplay-notifications"
                  key  = env.value
                }
              }
            }
          }
          security_context {
            allow_privilege_escalation = false
            read_only_root_filesystem  = true
            capabilities { drop = ["ALL"] }
          }
          resources {
            requests = { cpu = "30m", memory = "64Mi" }
            limits   = { cpu = "1", memory = "256Mi" }
          }
          liveness_probe {
            exec { command = ["node", "-e", "fetch('http://127.0.0.1:8093/live').then(r=>process.exit(r.ok?0:1))"] }
            period_seconds    = 20
            timeout_seconds   = 5
            failure_threshold = 5
          }
          readiness_probe {
            exec { command = ["node", "-e", "fetch('http://127.0.0.1:8093/ready').then(r=>process.exit(r.status===200?0:1))"] }
            period_seconds  = 10
            timeout_seconds = 4
          }
          volume_mount {
            name       = "access"
            mount_path = "/app"
            read_only  = true
          }
          volume_mount {
            name       = "images"
            mount_path = "/images"
            read_only  = true
          }
        }
        dynamic "volume" {
          for_each = local.relay_tls ? [1] : []
          content {
            name = "relay-tls"
            secret {
              secret_name  = "hollyplay-relay-client"
              default_mode = "0440"
            }
          }
        }
        volume {
          name = "access"
          config_map { name = kubernetes_config_map_v1.access.metadata[0].name }
        }
        container {
          name    = "ui"
          image   = var.images.web
          command = ["/usr/sbin/nginx"]
          args    = ["-g", "daemon off;", "-c", "/etc/nginx/hollygaming.conf"]
          dynamic "volume_mount" {
            for_each = local.relay_tls ? [1] : []
            content {
              name       = "relay-tls"
              mount_path = "/relay"
              read_only  = true
            }
          }
          port {
            name           = "http"
            container_port = local.port
          }
          dynamic "port" {
            for_each = var.admin_pairing_enabled ? [local.admin_port] : []
            content {
              name           = "admin-http"
              container_port = port.value
            }
          }
          security_context {
            allow_privilege_escalation = false
            read_only_root_filesystem  = true
            capabilities { drop = ["ALL"] }
          }
          resources {
            requests = { cpu = "10m", memory = "24Mi" }
            limits   = { cpu = "100m", memory = "64Mi" }
          }
          readiness_probe {
            http_get {
              path = "/hollygaming.html"
              port = "http"
            }
            period_seconds = 3
          }
          dynamic "volume_mount" {
            for_each = toset(["hollygaming.html", "stream.html", "admin-pair.html"])
            content {
              name       = "ui"
              mount_path = "/srv/hollygaming/${volume_mount.value}"
              sub_path   = volume_mount.value
              read_only  = true
            }
          }
          volume_mount {
            name       = "ui"
            mount_path = "/etc/nginx/hollygaming.conf"
            sub_path   = "nginx.conf"
            read_only  = true
          }
          volume_mount {
            name       = "tmp"
            mount_path = "/tmp"
          }
          volume_mount {
            name       = "art"
            mount_path = "/art"
            read_only  = true
          }
          volume_mount {
            name       = "images"
            mount_path = "/images"
            read_only  = true
          }
        }
        volume {
          name = "images"
          persistent_volume_claim {
            claim_name = kubernetes_persistent_volume_claim_v1.catalog["images"].metadata[0].name
            read_only  = true
          }
        }
        volume {
          name = "ui"
          config_map { name = kubernetes_config_map_v1.ui.metadata[0].name }
        }
        volume {
          name = "tmp"
          empty_dir { size_limit = "10Mi" }
        }
        volume {
          name = "art"
          projected {
            dynamic "sources" {
              for_each = kubernetes_config_map_v1.artwork
              content {
                config_map {
                  name = sources.value.metadata[0].name
                  dynamic "items" {
                    for_each = local.artwork[sources.key]
                    content {
                      key  = items.value
                      path = "${split("-", items.value)[0]}/${items.value}"
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

resource "kubernetes_service_v1" "ui" {
  metadata {
    name      = local.ui_name
    namespace = var.namespace
    labels    = local.ui_labels
  }
  spec {
    selector = local.ui_labels
    port {
      name        = "http"
      port        = local.port
      target_port = "http"
    }
  }
}

resource "kubernetes_service_v1" "admin" {
  count = var.admin_pairing_enabled ? 1 : 0

  metadata {
    name      = "${local.name}-admin"
    namespace = var.namespace
    labels    = local.ui_labels
  }
  spec {
    selector = local.ui_labels
    port {
      name        = "admin-http"
      port        = local.admin_port
      target_port = "admin-http"
    }
  }
}

resource "kubernetes_network_policy_v1" "ui" {
  metadata {
    name      = local.ui_name
    namespace = var.namespace
    labels    = local.ui_labels
  }
  spec {
    pod_selector { match_labels = local.ui_labels }
    policy_types = ["Ingress", "Egress"]
    ingress {
      from {
        namespace_selector {
          match_labels = { "kubernetes.io/metadata.name" = "ingress-nginx" }
        }
        pod_selector {
          match_labels = { "app.kubernetes.io/component" = "controller" }
        }
      }
      ports {
        protocol = "TCP"
        port     = local.port
      }
      dynamic "ports" {
        for_each = var.admin_pairing_enabled ? [local.admin_port] : []
        content {
          protocol = "TCP"
          port     = ports.value
        }
      }
    }

    egress {
      to {
        pod_selector { match_labels = { "app.kubernetes.io/name" = "hollyplay-postgres" } }
      }
      ports {
        protocol = "TCP"
        port     = 5432
      }
    }
    egress {
      to {
        pod_selector { match_labels = local.labels }
      }
      ports {
        protocol = "TCP"
        port     = local.port
      }
    }

    egress {
      to {
        namespace_selector { match_labels = { "kubernetes.io/metadata.name" = "kube-system" } }
        pod_selector { match_labels = { "k8s-app" = "kube-dns" } }
      }
      dynamic "ports" {
        for_each = ["UDP", "TCP"]
        content {
          protocol = ports.value
          port     = 53
        }
      }
    }
    egress {
      to {
        ip_block {
          cidr   = "0.0.0.0/0"
          except = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "169.254.0.0/16", "100.64.0.0/10"]
        }
      }
      ports {
        protocol = "TCP"
        port     = 443
      }
    }
    dynamic "egress" {
      for_each = toset(concat(
        var.dualsense_enabled ? [local.dualsense_port] : [],
        var.session_control_enabled ? [local.session_control_port] : []
      ))
      content {
        to {
          ip_block { cidr = var.gaming_host_cidr }
        }
        ports {
          protocol = "TCP"
          port     = egress.value
        }
      }
    }

  }
}

output "ui_service" {
  value = {
    name  = kubernetes_service_v1.ui.metadata[0].name
    port  = kubernetes_service_v1.ui.spec[0].port[0].port
    paths = ["/api/"]
  }
}

output "admin_service" {
  value = var.admin_pairing_enabled ? {
    name = kubernetes_service_v1.admin[0].metadata[0].name
    port = local.admin_port
  } : null
}
