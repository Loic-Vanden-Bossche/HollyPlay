terraform {
  required_version = ">= 1.15.8"
  required_providers {
    kubernetes = { source = "hashicorp/kubernetes", version = "~> 3.2.1" }
    random     = { source = "hashicorp/random", version = "~> 3.7" }
  }
}
provider "kubernetes" {
  config_path    = pathexpand("~/.kube/config")
  config_context = "kubernetes-admin@kubernetes"
}
locals {
  namespace = "hollygaming"
  name      = "hollyplay-postgres"
  labels    = { "app.kubernetes.io/name" = local.name, "app.kubernetes.io/managed-by" = "terraform" }
}
ephemeral "random_password" "runtime" {
  length  = 48
  special = false
}
ephemeral "random_password" "migrate" {
  length  = 48
  special = false
}
resource "kubernetes_secret_v1" "credentials" {
  metadata {
    name      = local.name
    namespace = local.namespace
  }
  data_wo = {
    DATABASE_URL     = "postgresql://portal:${ephemeral.random_password.runtime.result}@${local.name}:5432/hollyplay"
    APP_PASSWORD     = ephemeral.random_password.runtime.result
    MIGRATE_PASSWORD = ephemeral.random_password.migrate.result
  }
  data_wo_revision = 1
  lifecycle { prevent_destroy = true }
}
resource "kubernetes_config_map_v1" "init" {
  metadata {
    name      = local.name
    namespace = local.namespace
  }
  data = { "init.sql" = <<-SQL
  \getenv runtime APP_PASSWORD
  \getenv migrate MIGRATE_PASSWORD
  CREATE ROLE portal LOGIN PASSWORD :'runtime';
  CREATE ROLE migrator LOGIN PASSWORD :'migrate';
  ALTER DATABASE hollyplay OWNER TO migrator;
  REVOKE ALL ON DATABASE hollyplay FROM PUBLIC;
  GRANT CONNECT ON DATABASE hollyplay TO portal;
  GRANT USAGE ON SCHEMA public TO portal;
 SQL
  }
}
resource "kubernetes_persistent_volume_claim_v1" "db" {
  metadata {
    name      = local.name
    namespace = local.namespace
  }
  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = "local-path"
    resources { requests = { storage = "1Gi" } }
  }
  wait_until_bound = false
  lifecycle { prevent_destroy = true }
}
resource "kubernetes_service_v1" "db" {
  metadata {
    name      = local.name
    namespace = local.namespace
  }
  spec {
    selector = local.labels
    port {
      port        = 5432
      target_port = 5432
    }
  }
}
resource "kubernetes_network_policy_v1" "db" {
  metadata {
    name      = local.name
    namespace = local.namespace
  }
  spec {
    pod_selector { match_labels = local.labels }
    policy_types = ["Ingress", "Egress"]
    ingress {
      from {
        pod_selector { match_labels = { "app.kubernetes.io/component" = "browser-ui", "app.kubernetes.io/name" = "hollygaming" } }
      }
      ports {
        protocol = "TCP"
        port     = 5432
      }
    }
  }
}
resource "kubernetes_deployment_v1" "db" {
  depends_on = [kubernetes_network_policy_v1.db]
  metadata {
    name      = local.name
    namespace = local.namespace
  }
  spec {
    replicas = 1
    strategy { type = "Recreate" }
    selector { match_labels = local.labels }
    template {
      metadata { labels = local.labels }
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
          command = ["/bin/sh", "-ec", "export POSTGRES_PASSWORD=$(head -c 36 /dev/urandom | base64); exec docker-entrypoint.sh postgres -c shared_buffers=32MB -c max_connections=24"]
          env {
            name  = "POSTGRES_DB"
            value = "hollyplay"
          }
          dynamic "env" {
            for_each = toset(["APP_PASSWORD", "MIGRATE_PASSWORD"])
            content {
              name = env.value
              value_from {
                secret_key_ref {
                  name = kubernetes_secret_v1.credentials.metadata[0].name
                  key  = env.value
                }
              }
            }
          }
          security_context {
            allow_privilege_escalation = false
            capabilities { drop = ["ALL"] }
          }
          resources {
            requests = { cpu = "20m", memory = "64Mi" }
            limits   = { cpu = "500m", memory = "256Mi" }
          }
          readiness_probe {
            exec { command = ["psql", "-U", "portal", "-d", "hollyplay", "-c", "select 1"] }
            period_seconds = 5
          }
          volume_mount {
            name       = "db"
            mount_path = "/var/lib/postgresql"
          }
          volume_mount {
            name       = "init"
            mount_path = "/docker-entrypoint-initdb.d"
            read_only  = true
          }
        }
        volume {
          name = "db"
          persistent_volume_claim { claim_name = kubernetes_persistent_volume_claim_v1.db.metadata[0].name }
        }
        volume {
          name = "init"
          config_map { name = kubernetes_config_map_v1.init.metadata[0].name }
        }
      }
    }
  }
}
