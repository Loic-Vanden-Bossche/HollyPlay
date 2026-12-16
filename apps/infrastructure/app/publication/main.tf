variable "groups" { type = map(list(string)) }
variable "sizes" { type = map(number) }
variable "manifest" { type = string }

locals {
  limit = 1048576
  # Preserve stable names when possible. A larger group gets one map per file.
  batches = flatten([
    for name, files in var.groups :
    sum(concat([0], [for file in files : var.sizes[file]])) <= local.limit ?
    [{ name = name, files = files }] :
    [for file in files : { name = "split-${substr(sha256(jsonencode([name, file])), 0, 24)}", files = [file] }]
  ])
  encoded = base64encode(var.manifest)
  bytes   = length(local.encoded) / 4 * 3 - (endswith(local.encoded, "==") ? 2 : endswith(local.encoded, "=") ? 1 : 0)
}
output "groups" {
  value = { for batch in local.batches : batch.name => batch.files }
  precondition {
    condition     = alltrue([for size in values(var.sizes) : size <= local.limit])
    error_message = "Artwork exceeds 1 MiB per file. Compress the image or publish it on protected storage."
  }
}
output "manifest" {
  value = var.manifest
  precondition {
    condition     = local.bytes <= local.limit
    error_message = "library.json exceeds 1 MiB. Reduce the catalog or move it to protected storage."
  }
}
