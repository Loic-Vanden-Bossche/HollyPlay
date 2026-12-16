variables {
  groups   = { archive = ["one", "two"] }
  sizes    = { one = 800000, two = 248576 }
  manifest = "[]"
}
run "preserve_empty_game" {
  command = plan
  variables { groups = { game = [] } }
  assert {
    condition     = length(output.groups.game) == 0
    error_message = "Keep the existing ConfigMap for a game without local artwork."
  }
}
run "exact_limit" {
  command = plan
  assert {
    condition     = length(output.groups.archive) == 2
    error_message = "A group of exactly 1 MiB should fit."
  }
}
run "split_over_limit" {
  command = plan
  variables { sizes = { one = 800000, two = 248577 } }
  assert {
    condition     = length(output.groups) == 2 && length(flatten(values(output.groups))) == 2
    error_message = "Both images must be retained separately."
  }
}
run "reject_oversize_file" {
  command = plan
  variables { sizes = { one = 1048577, two = 1 } }
  expect_failures = [output.groups]
}
run "reject_utf8_manifest" {
  command = plan
  variables { manifest = join("", [for i in range(513) : join("", [for j in range(1024) : "é"])]) }
  expect_failures = [output.manifest]
}
