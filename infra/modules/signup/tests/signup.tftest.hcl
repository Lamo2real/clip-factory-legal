# Offline plan test (mock AWS provider, no credentials, no AWS calls):
#   cd infra/modules/signup && terraform init -backend=false && terraform test

mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:cf-test" }
  }
}

variables {
  name            = "cf-test"
  lambda_zip_path = "main.tf"
  table_name      = "cf-test-data"
  table_arn       = "arn:aws:dynamodb:eu-north-1:123456789012:table/cf-test-data"
}

run "the_trigger_is_small_quick_and_reaches_only_its_partitions" {
  command = plan

  assert {
    condition     = aws_lambda_function.signup.handler == "clipfactory_api.signup.triggers.handler"
    error_message = "The sign-up Lambda runs clipfactory_api.signup.triggers.handler."
  }

  assert {
    condition     = aws_lambda_function.signup.timeout <= 5
    error_message = "Cognito waits 5 seconds for a trigger, so the function must not run longer."
  }

  assert {
    condition     = strcontains(aws_iam_role_policy.signup.policy, "dynamodb:LeadingKeys") && strcontains(aws_iam_role_policy.signup.policy, "SIGNUP#*") && strcontains(aws_iam_role_policy.signup.policy, "MAILLIST")
    error_message = "The role reaches only SIGNUP#*, TENANT, USER#* and MAILLIST."
  }

  assert {
    condition     = !strcontains(aws_iam_role_policy.signup.policy, "secretsmanager") && !strcontains(aws_iam_role_policy.signup.policy, "s3:")
    error_message = "The sign-up trigger holds no secret and no file access."
  }
}
