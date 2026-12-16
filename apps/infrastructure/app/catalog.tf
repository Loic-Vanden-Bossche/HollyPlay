locals {
  catalog_labels = merge(local.labels, { "app.kubernetes.io/component" = "catalog" })
  catalog_files = {
    "initialize.sql" = "CREATE ROLE catalog LOGIN; GRANT CREATE ON SCHEMA public TO catalog;"
    "rows.json"      = jsonencode(local.library)
  }
}

resource "kubernetes_config_map_v1" "catalog" {
  metadata {
    name      = "${local.name}-catalog"
    namespace = var.namespace
    labels    = local.catalog_labels
  }
  data = local.catalog_files
}

resource "kubernetes_persistent_volume_claim_v1" "catalog" {
  for_each = { database = "1Gi", images = "2Gi" }
  metadata {
    name      = "${local.name}-catalog-${each.key}"
    namespace = var.namespace
    labels    = local.catalog_labels
  }
  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = var.storage_class
    resources { requests = { storage = each.value } }
  }
  wait_until_bound = false
  lifecycle { prevent_destroy = true }
}

# PostgreSQL is reachable only over this pod's Unix socket. No DB service or inbound network port.
resource "kubernetes_deployment_v1" "catalog" {
  metadata {
    name      = "${local.name}-catalog"
    namespace = var.namespace
    labels    = local.catalog_labels
  }
  spec {
    replicas = 1
    strategy { type = "Recreate" }
    selector { match_labels = local.catalog_labels }
    template {
      metadata {
        labels      = local.catalog_labels
        annotations = { "hollyplay/catalog" = sha256(jsonencode(local.catalog_files)) }
      }
      spec {
        automount_service_account_token = false
        security_context {
          run_as_non_root = true
          run_as_user     = 70
          run_as_group    = 70
          fs_group        = 70
          seccomp_profile { type = "RuntimeDefault" }
        }
        container {
          name    = "postgres"
          image   = "postgres:18.7-alpine@sha256:b6972e1115a4ff8eba5d7f7d19184926d1e16d7d1136ae1e1a7ebf286da0f015"
          command = ["/bin/sh", "-ec", "export POSTGRES_PASSWORD=$(head -c 36 /dev/urandom | base64); exec docker-entrypoint.sh postgres -c listen_addresses= -c shared_buffers=32MB -c max_connections=12"]
          env {
            name  = "POSTGRES_DB"
            value = "hollyplay"
          }
          security_context {
            allow_privilege_escalation = false
            capabilities { drop = ["ALL"] }
          }
          resources {
            requests = { cpu = "10m", memory = "64Mi" }
            limits   = { cpu = "300m", memory = "192Mi" }
          }
          readiness_probe {
            exec { command = ["psql", "-U", "catalog", "-d", "hollyplay", "-c", "select 1"] }
            period_seconds  = 10
            timeout_seconds = 3
          }
          volume_mount {
            name       = "database"
            mount_path = "/var/lib/postgresql"
          }
          volume_mount {
            name       = "socket"
            mount_path = "/var/run/postgresql"
          }
          volume_mount {
            name       = "code"
            mount_path = "/docker-entrypoint-initdb.d/initialize.sql"
            sub_path   = "initialize.sql"
            read_only  = true
          }
        }
        container {
          name  = "enrichment"
          image = var.images.worker
          security_context {
            run_as_user                = 101
            allow_privilege_escalation = false
            read_only_root_filesystem  = true
            capabilities { drop = ["ALL"] }
          }
          resources {
            requests = { cpu = "10m", memory = "48Mi" }
            limits   = { cpu = "500m", memory = "384Mi" }
          }
          dynamic "volume_mount" {
            for_each = { code = "/catalog", keys = "/keys", images = "/cache", socket = "/var/run/postgresql" }
            content {
              name       = volume_mount.key
              mount_path = volume_mount.value
              read_only  = volume_mount.key != "images"
            }
          }
        }
        volume {
          name = "code"
          config_map { name = kubernetes_config_map_v1.catalog.metadata[0].name }
        }
        volume {
          name = "keys"
          secret {
            secret_name  = "hollygaming-catalog-keys"
            optional     = true
            default_mode = "0440"
          }
        }
        dynamic "volume" {
          for_each = kubernetes_persistent_volume_claim_v1.catalog
          content {
            name = volume.key
            persistent_volume_claim { claim_name = volume.value.metadata[0].name }
          }
        }
        volume {
          name = "socket"
          empty_dir {}
        }
      }
    }
  }
  depends_on = [kubernetes_network_policy_v1.catalog]
}

resource "kubernetes_network_policy_v1" "catalog" {
  metadata {
    name      = "${local.name}-catalog"
    namespace = var.namespace
    labels    = local.catalog_labels
  }
  spec {
    pod_selector { match_labels = local.catalog_labels }
    policy_types = ["Ingress", "Egress"]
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
  }
}
