variable "kubeconfig_path" {
  type    = string
  default = "~/.kube/config"
}

variable "kubeconfig_context" {
  type    = string
  default = "kubernetes-admin@kubernetes"
}

variable "hostname" {
  type    = string
  default = "hollyplay.chbrx.com"
}

variable "admin_hostname" {
  description = "Public HTTPS hostname for the authenticated Moonlight pairing page. Leave null to disable it."
  type        = string
  default     = null

  validation {
    condition = var.admin_hostname == null || (
      var.admin_hostname != var.hostname && var.publish_https && var.session_control_enabled &&
      can(regex("^[a-z0-9-]+(\\.[a-z0-9-]+)+$", var.admin_hostname))
    )
    error_message = "Use a separate DNS hostname and enable HTTPS publication and the Windows session relay."
  }
}

variable "gaming_host_cidr" {
  description = "Private address of the Windows Sunshine host, restricted to one IPv4 address."
  type        = string

  validation {
    condition     = can(cidrnetmask(var.gaming_host_cidr)) && endswith(var.gaming_host_cidr, "/32")
    error_message = "Use an IPv4 host CIDR ending in /32."
  }
}

variable "publish_https" {
  description = "Publish the ingress after creating the administrator in the private bootstrap phase."
  type        = bool
  default     = false
}

variable "storage_class" {
  type    = string
  default = "local-path"
}

variable "dualsense_enabled" {
  description = "Route the authenticated DualSense relay to the Windows game session."
  type        = bool
  default     = false
}

variable "session_control_enabled" {
  description = "Allow the portal to start and stop the isolated Windows game session."
  type        = bool
  default     = false
}

variable "wake_on_lan" {
  description = "Wake-on-LAN relay node, cluster-only IPv4 listener, LAN IPv4 address and subnet, and the gaming PC Ethernet MAC. Leave null to disable it."
  type = object({
    node        = string
    address     = string
    lan_address = string
    subnet      = string
    mac         = string
  })
  default = null

  validation {
    condition = var.wake_on_lan == null ? true : (
      var.publish_https && var.session_control_enabled &&
      can(regex("^[a-z0-9.-]+$", var.wake_on_lan.node)) &&
      can(cidrnetmask("${var.wake_on_lan.address}/32")) &&
      can(cidrnetmask("${var.wake_on_lan.lan_address}/32")) &&
      can(cidrnetmask(var.wake_on_lan.subnet)) &&
      can(regex("^(?:[0-9a-fA-F]{2}[:-]?){5}[0-9a-fA-F]{2}$", var.wake_on_lan.mac))
    )
    error_message = "Wake-on-LAN requires HTTPS, session control, cluster and LAN IPv4 addresses, the LAN subnet, and the gaming PC Ethernet MAC."
  }
}
