terraform {
  required_providers {
    kubernetes = {
      source = "hashicorp/kubernetes"
    }
  }
}

variable "namespace" { type = string }
variable "hostname" { type = string }
variable "service_name" { type = string }
variable "service_port" { type = number }
variable "ui_service" {
  type = object({ name = string, port = number, paths = list(string) })
}
variable "admin_hostname" {
  type = string
}
variable "admin_service" {
  type = object({ name = string, port = number })
}

resource "kubernetes_ingress_v1" "gateway" {
  metadata {
    name      = "hollygaming"
    namespace = var.namespace
    annotations = {
      "cert-manager.io/cluster-issuer"                 = "letsencrypt-production"
      "nginx.ingress.kubernetes.io/app-root"           = "/hollygaming.html"
      "nginx.ingress.kubernetes.io/proxy-buffering"    = "off"
      "nginx.ingress.kubernetes.io/proxy-read-timeout" = "3600"
      "nginx.ingress.kubernetes.io/proxy-send-timeout" = "3600"
      "nginx.ingress.kubernetes.io/ssl-redirect"       = "true"
    }
  }
  spec {
    ingress_class_name = "nginx"
    rule {
      host = var.hostname
      http {
        dynamic "path" {
          for_each = var.ui_service.paths
          content {
            path      = path.value
            path_type = endswith(path.value, "/") ? "Prefix" : "Exact"
            backend {
              service {
                name = var.ui_service.name
                port { number = var.ui_service.port }
              }
            }
          }
        }
        path {
          path      = "/"
          path_type = "Prefix"
          backend {
            service {
              name = var.service_name
              port { number = var.service_port }
            }
          }
        }
      }
    }
    tls {
      hosts       = [var.hostname]
      secret_name = "hollygaming-tls"
    }
  }
}

resource "kubernetes_ingress_v1" "admin" {
  count = var.admin_hostname != null ? 1 : 0

  metadata {
    name      = "hollygaming-admin"
    namespace = var.namespace
    annotations = {
      "cert-manager.io/cluster-issuer"           = "letsencrypt-production"
      "nginx.ingress.kubernetes.io/ssl-redirect" = "true"
      "nginx.ingress.kubernetes.io/limit-rpm"    = "30"
    }
  }
  spec {
    ingress_class_name = "nginx"
    rule {
      host = var.admin_hostname
      http {
        path {
          path      = "/"
          path_type = "Prefix"
          backend {
            service {
              name = var.admin_service.name
              port { number = var.admin_service.port }
            }
          }
        }
      }
    }
    tls {
      hosts       = [var.admin_hostname]
      secret_name = "hollygaming-admin-tls"
    }
  }
}
