# Offline plan test (mock AWS provider, no credentials, no AWS calls):
#   cd infra/modules/mail && terraform init -backend=false && terraform test

mock_provider "aws" {
  override_during = plan

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:eu-north-1:123456789012:log-group:cf-test" }
  }
  mock_resource "aws_sqs_queue" {
    defaults = { arn = "arn:aws:sqs:eu-north-1:123456789012:cf-test-mail" }
  }
  mock_resource "aws_secretsmanager_secret" {
    defaults = { arn = "arn:aws:secretsmanager:eu-north-1:123456789012:secret:cf-test/mail/unsub-key-AbCdEf" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:eu-north-1:123456789012:cf-test-mail-events" }
  }
}

variables {
  name            = "cf-test"
  region          = "eu-north-1"
  account_id      = "123456789012"
  lambda_zip_path = "main.tf"
  app_url         = "https://app.example.test"
  api_url         = "https://api.example.test"
  table_name      = "cf-test-data"
  table_arn       = "arn:aws:dynamodb:eu-north-1:123456789012:table/cf-test-data"
}

run "with_no_domain_no_ses_exists" {
  command = plan

  assert {
    condition     = length(aws_sesv2_email_identity.mail) == 0 && length(aws_sesv2_configuration_set.mail) == 0 && length(aws_sns_topic.events) == 0
    error_message = "With ses_sender_domain empty (the default) no SES identity, configuration set or topic is created."
  }

  assert {
    condition     = !strcontains(aws_iam_role_policy.mail.policy, "ses:SendEmail")
    error_message = "With no domain the sender may not send."
  }

  assert {
    condition     = aws_lambda_function.mail.handler == "clipfactory_api.mail.sender.handler" && aws_lambda_event_source_mapping.mail.scaling_config[0].maximum_concurrency == 2 && aws_lambda_event_source_mapping.mail.batch_size == 1
    error_message = "One queue message at a time, two copies at most."
  }

  assert {
    condition     = strcontains(aws_iam_role_policy.mail.policy, "dynamodb:LeadingKeys") && strcontains(aws_iam_role_policy.mail.policy, "MAILCAMP#*")
    error_message = "The sender reaches only its own partitions."
  }

  assert {
    condition     = aws_sqs_queue.mail.sqs_managed_sse_enabled && aws_sqs_queue.dead.sqs_managed_sse_enabled
    error_message = "The queues hold people's ids: encrypted at rest."
  }
}

run "a_domain_creates_the_identity_the_events_and_the_send_grant" {
  command = plan

  variables {
    ses_sender_domain = "mail.example.test"
  }

  assert {
    condition     = length(aws_sesv2_email_identity.mail) == 1 && length(aws_sesv2_configuration_set_event_destination.events) == 1 && length(aws_sns_topic_subscription.events) == 1
    error_message = "A sender domain creates the identity, the bounce and complaint events and their subscription."
  }

  assert {
    condition     = strcontains(aws_iam_role_policy.mail.policy, "identity/mail.example.test") && strcontains(aws_iam_role_policy.mail.policy, "configuration-set/cf-test-mail")
    error_message = "The send grant names the one identity and the one configuration set."
  }

  assert {
    condition     = aws_lambda_function.mail.environment[0].variables.SES_CONFIG_SET == "cf-test-mail"
    error_message = "The sender knows the configuration set."
  }
}

run "a_bad_domain_is_refused" {
  command = plan

  variables {
    ses_sender_domain = "Not A Domain"
  }

  expect_failures = [var.ses_sender_domain]
}
