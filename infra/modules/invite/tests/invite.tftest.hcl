# Offline plan test (mock AWS provider, no credentials, no AWS calls):
#   cd infra/modules/invite && terraform init -backend=false && terraform test

mock_provider "aws" {}

variables {
  name            = "cf-test"
  lambda_zip_path = "main.tf"
  app_url         = "https://app.example.test"
}

run "the_invitation_lambda_is_small_and_quick" {
  command = plan

  assert {
    condition     = aws_lambda_function.invite.handler == "clipfactory_api.invite_email.handler"
    error_message = "The invitation Lambda runs clipfactory_api.invite_email.handler."
  }

  assert {
    condition     = aws_lambda_function.invite.timeout <= 5
    error_message = "Cognito waits 5 seconds for a trigger, so the function must not run longer."
  }

  assert {
    condition     = aws_lambda_function.invite.environment[0].variables.APP_URL == "https://app.example.test"
    error_message = "The button opens the app: APP_URL is the app's address."
  }
}
