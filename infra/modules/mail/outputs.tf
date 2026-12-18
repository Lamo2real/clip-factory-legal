output "queue_url" { value = aws_sqs_queue.mail.url }
output "queue_arn" { value = aws_sqs_queue.mail.arn }
output "unsub_key_secret_arn" { value = aws_secretsmanager_secret.unsub_key.arn }
output "function_name" { value = aws_lambda_function.mail.function_name }
output "function_arn" { value = aws_lambda_function.mail.arn }
output "sender_domain" { value = var.ses_sender_domain }
output "config_set_name" { value = local.config_set }
# The SES identity's and configuration set's ARNs, built from names, for the API's send grant.
output "identity_arn" { value = local.ses_on ? local.identity_arn : "" }
output "config_set_arn" { value = local.ses_on ? local.config_arn : "" }
