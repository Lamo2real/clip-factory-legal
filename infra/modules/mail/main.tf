# The owner's marketing email (docs/CONTRACTS.md §112, ADR-179): a queue of recipients, the small Lambda that sends them
# through Amazon SES (and handles bounces and complaints), and the key that signs every unsubscribe link.
#
# Everything is new. With ``ses_sender_domain`` empty (the default) no SES identity, configuration set or topic exists: the
# queue, the Lambda and the key are free, idle and harmless, and the Write email screen shows "Sending needs one setup
# step". Setting the domain creates the identity (Easy DKIM) and the three DNS records appear in the app. Only the
# owner can add those records and ask AWS for production access.
#
# SES prices: $0.10 per 1,000 emails. The key's secret costs about $0.40 a month.
terraform {
  required_version = ">= 1.11.0"
  required_providers {
    aws    = { source = "hashicorp/aws", version = ">= 6.68.0, < 7.0.0" }
    random = { source = "hashicorp/random", version = ">= 3.7.0, < 4.0.0" }
  }
}

locals {
  tags           = { Component = "mail" }
  function_name  = "${var.name}-mail"
  ses_on         = var.ses_sender_domain != ""
  config_set     = local.ses_on ? "${var.name}-mail" : ""
  identity_arn   = "arn:aws:ses:${var.region}:${var.account_id}:identity/${var.ses_sender_domain}"
  config_arn     = "arn:aws:ses:${var.region}:${var.account_id}:configuration-set/${local.config_set}"
  data_rw        = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:BatchGetItem", "dynamodb:TransactWriteItems", "dynamodb:ConditionCheckItem"]
  lambda_timeout = 60
}

# ---------- the unsubscribe key ----------
# HMAC key for every unsubscribe link (api/.../mail/token.py). Generated during apply and written only to Secrets Manager
# (write-only argument): it never enters the plan or the state. It is never rotated by a deploy (every link already sent
# must keep working); to rotate, add a "v2" entry by hand and keep "v1" until old mail is no longer worth honouring.
ephemeral "random_password" "unsub_key" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "unsub_key" {
  name        = "${var.name}/mail/unsub-key"
  description = "Signs the unsubscribe links in Clip Factory's emails (docs/CONTRACTS.md §112). Never shown."
  tags        = local.tags

  # Owner rule (2026-11-17): deploys never reset what the owner set up. A new key would break every unsubscribe link already
  # sent, so Terraform must never destroy or replace it. The deploy's delete gate checks the plan too.
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_secretsmanager_secret_version" "unsub_key" {
  secret_id                = aws_secretsmanager_secret.unsub_key.id
  secret_string_wo         = jsonencode({ v1 = ephemeral.random_password.unsub_key.result })
  secret_string_wo_version = 1 # never bumped: every unsubscribe link already sent would stop working
}

# ---------- the queue ----------
resource "aws_sqs_queue" "dead" {
  name                      = "${local.function_name}-dead"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
  tags                      = local.tags
}

resource "aws_sqs_queue" "mail" {
  name                       = local.function_name
  visibility_timeout_seconds = local.lambda_timeout * 6
  message_retention_seconds  = 86400
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dead.arn
    maxReceiveCount     = 5
  })
  tags = local.tags
}

# ---------- the sender ----------
resource "aws_cloudwatch_log_group" "mail" {
  name              = "/aws/lambda/${local.function_name}"
  retention_in_days = var.log_retention_days
  tags              = local.tags
}

resource "aws_iam_role" "mail" {
  name                 = "${var.name}-fn-mail"
  permissions_boundary = var.permissions_boundary_arn == "" ? null : var.permissions_boundary_arn
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "mail" {
  name = "least-privilege"
  role = aws_iam_role.mail.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [
        { Sid = "Logs", Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.mail.arn}:*" },
        {
          Sid       = "Data"
          Effect    = "Allow"
          Action    = local.data_rw
          Resource  = [var.table_arn]
          Condition = { "ForAllValues:StringLike" = { "dynamodb:LeadingKeys" = ["MAILLIST", "MAILCAMP#*", "MAILCAMPS", "USER#*", "TENANT"] } }
        },
        { Sid = "Queue", Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"], Resource = [aws_sqs_queue.mail.arn] },
        { Sid = "UnsubscribeKey", Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.unsub_key.arn] },
      ],
      local.ses_on ? [
        { Sid = "Send", Effect = "Allow", Action = ["ses:SendEmail"], Resource = [local.identity_arn, local.config_arn] },
      ] : [],
    )
  })
}

resource "aws_lambda_function" "mail" {
  function_name    = local.function_name
  role             = aws_iam_role.mail.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "clipfactory_api.mail.sender.handler"
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)
  timeout          = local.lambda_timeout
  memory_size      = 256

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.mail.name
  }
  environment {
    variables = {
      TABLE_NAME           = var.table_name
      APP_URL              = var.app_url
      API_URL              = var.api_url
      UNSUB_KEY_SECRET_ARN = aws_secretsmanager_secret.unsub_key.arn
      SES_SENDER_DOMAIN    = var.ses_sender_domain
      SES_CONFIG_SET       = local.config_set
      SES_RATE             = tostring(var.ses_rate)
    }
  }

  tags       = local.tags
  depends_on = [aws_iam_role_policy.mail]
}

# One message (10 people) at a time, at most two copies at once: about SES_RATE x 2 sends a second at the most, under SES's
# default of 14 a second, with no reserved concurrency (a new account may not have the room for it).
resource "aws_lambda_event_source_mapping" "mail" {
  event_source_arn = aws_sqs_queue.mail.arn
  function_name    = aws_lambda_function.mail.arn
  batch_size       = 1
  scaling_config {
    maximum_concurrency = 2
  }
}

# ---------- SES (only when a sender domain is set) ----------
resource "aws_sesv2_configuration_set" "mail" {
  count                  = local.ses_on ? 1 : 0
  configuration_set_name = local.config_set
  reputation_options {
    reputation_metrics_enabled = true
  }
  sending_options {
    sending_enabled = true
  }
  delivery_options {
    tls_policy = "REQUIRE"
  }
  tags = local.tags
}

resource "aws_sesv2_email_identity" "mail" {
  count                  = local.ses_on ? 1 : 0
  email_identity         = var.ses_sender_domain
  configuration_set_name = aws_sesv2_configuration_set.mail[0].configuration_set_name
  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
  tags = local.tags
}

resource "aws_sns_topic" "events" {
  count             = local.ses_on ? 1 : 0
  name              = "${local.function_name}-events"
  kms_master_key_id = "alias/aws/sns"
  tags              = local.tags
}

data "aws_iam_policy_document" "events" {
  count = local.ses_on ? 1 : 0
  statement {
    sid       = "SesPublishes"
    effect    = "Allow"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.events[0].arn]
    principals {
      type        = "Service"
      identifiers = ["ses.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceAccount"
      values   = [var.account_id]
    }
  }
}

resource "aws_sns_topic_policy" "events" {
  count  = local.ses_on ? 1 : 0
  arn    = aws_sns_topic.events[0].arn
  policy = data.aws_iam_policy_document.events[0].json
}

resource "aws_sesv2_configuration_set_event_destination" "events" {
  count                  = local.ses_on ? 1 : 0
  configuration_set_name = aws_sesv2_configuration_set.mail[0].configuration_set_name
  event_destination_name = "bounces-and-complaints"
  event_destination {
    enabled              = true
    matching_event_types = ["BOUNCE", "COMPLAINT"]
    sns_destination {
      topic_arn = aws_sns_topic.events[0].arn
    }
  }
  depends_on = [aws_sns_topic_policy.events]
}

resource "aws_sns_topic_subscription" "events" {
  count     = local.ses_on ? 1 : 0
  topic_arn = aws_sns_topic.events[0].arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.mail.arn
}

resource "aws_lambda_permission" "events" {
  count         = local.ses_on ? 1 : 0
  statement_id  = "ses-events"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.mail.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = aws_sns_topic.events[0].arn
}
