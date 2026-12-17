# Offline plan test (mock AWS provider, no credentials, no AWS calls):
#   cd infra/modules/auth && terraform init -backend=false && terraform test
#
# On first sign-in the owner reads the temporary password from email and then chooses their own. Both steps run in
# one Cognito auth session, which by default expires after 3 minutes; that is too short, so it is set to 15.

mock_provider "aws" {}

variables {
  name        = "cf-test"
  owner_email = "owner@example.test"
  app_url     = "https://app.example.test"
}

run "first_sign_in_session_lasts_fifteen_minutes" {
  command = plan

  assert {
    condition     = aws_cognito_user_pool_client.web.auth_session_validity == 15
    error_message = "auth_session_validity must be 15 minutes so the choose-a-password step does not expire."
  }
}

run "the_friendly_invitation_is_an_in_place_trigger_and_the_pool_keeps_its_identity_settings" {
  command = plan

  variables {
    custom_message_lambda_arn = "arn:aws:lambda:eu-north-1:123456789012:function:cf-test-invite"
  }

  assert {
    condition     = aws_cognito_user_pool.this.lambda_config[0].custom_message == "arn:aws:lambda:eu-north-1:123456789012:function:cf-test-invite"
    error_message = "The CustomMessage trigger must be the invitation Lambda."
  }

  # These arguments force a NEW pool (and lose every user): they must stay exactly as they were (docs/CONTRACTS.md §107).
  assert {
    condition     = toset(aws_cognito_user_pool.this.username_attributes) == toset(["email"]) && toset(aws_cognito_user_pool.this.auto_verified_attributes) == toset(["email"])
    error_message = "username_attributes and auto_verified_attributes must not change."
  }

  assert {
    condition     = aws_cognito_user_pool.this.admin_create_user_config[0].allow_admin_create_user_only == true
    error_message = "Only the owner adds people: no self sign-up."
  }
}

run "without_the_trigger_there_is_no_lambda_config" {
  command = plan

  assert {
    condition     = length(aws_cognito_user_pool.this.lambda_config) == 0
    error_message = "No trigger when none is given."
  }
}
