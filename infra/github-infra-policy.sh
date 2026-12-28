# The documents infra/github-infra.sh writes, kept apart so a test can read them
# (runtime/test/infra-policy.test.ts). Sourced, not run.
#
# One permissions boundary per role infra/aws.sh writes, each the most that role
# may ever do, whatever its own policy says: no more than the policy infra/aws.sh
# gives it. So no run of the Infra workflow can give one role another's reach:
# the deploy role or the Android release role never gets the function's reach to
# kiff/agents' secrets. Only a person changes a boundary, through
# infra/github-infra.sh.

# tafs_lambda_boundary REGION ACCOUNT READS: the function's role (tafs-cloud-lambda). Its
# own policy (tafs-cloud-access), and the logs of AWS's AWSLambdaBasicExecutionRole,
# which infra/aws.sh attaches: the names table's items; a row put in the record of uses
# from Brazil, and nothing else there; kiff/agents' API, by its
# function URL alone; the function invoking itself (a person's data download);
# kiff/agents' key and alert secrets, made, set, described and deleted (never read);
# and reading exactly the secrets its live policy reads today, and those named to
# infra/github-infra.sh for it to read next (READS, a JSON array of their ARNs, each read
# from that policy or looked up): never a guess at a name, so the boundary is never
# narrower than the policy, and wider only by what was named. And assuming the phone
# door's one claim role, kiff-phone-claim (docs/doors.md), the only sts action.
tafs_lambda_boundary() {
  local region=$1 account=$2 reads=$3
  local secret="arn:aws:secretsmanager:$region:$account:secret"
  cat <<POLICY
{"Version":"2012-10-17","Statement":[
 {"Sid":"Logs","Effect":"Allow","Action":["logs:CreateLogGroup","logs:CreateLogStream","logs:PutLogEvents"],
  "Resource":["arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud","arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud:*",
   "arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud-stream","arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud-stream:*"]},
 {"Sid":"NamesTable","Effect":"Allow","Action":["dynamodb:GetItem","dynamodb:PutItem","dynamodb:UpdateItem","dynamodb:DeleteItem","dynamodb:Scan"],
  "Resource":"arn:aws:dynamodb:$region:$account:table/tafs-cloud-names"},
 {"Sid":"ARowOfTheRecord","Effect":"Allow","Action":"dynamodb:PutItem","Resource":"arn:aws:dynamodb:$region:$account:table/tafs-access-records",
  "Condition":{"StringEqualsIfExists":{"dynamodb:ReturnValues":"NONE"}}},
 {"Sid":"AgentsByItsUrl","Effect":"Allow","Action":"lambda:InvokeFunctionUrl","Resource":"arn:aws:lambda:$region:$account:function:agents",
  "Condition":{"StringEquals":{"lambda:FunctionUrlAuthType":"AWS_IAM"}}},
 {"Sid":"AgentsThroughItsUrl","Effect":"Allow","Action":"lambda:InvokeFunction","Resource":"arn:aws:lambda:$region:$account:function:agents",
  "Condition":{"Bool":{"lambda:InvokedViaFunctionUrl":"true"}}},
 {"Sid":"ItselfOnly","Effect":"Allow","Action":"lambda:InvokeFunction","Resource":"arn:aws:lambda:$region:$account:function:tafs-cloud"},
 {"Sid":"AgentsKeys","Effect":"Allow","Action":["secretsmanager:CreateSecret","secretsmanager:PutSecretValue","secretsmanager:DeleteSecret","secretsmanager:DescribeSecret"],
  "Resource":["$secret:agents/*","$secret:agents-accounts/*"]},
 {"Sid":"PhoneClaimRole","Effect":"Allow","Action":"sts:AssumeRole","Resource":"arn:aws:iam::$account:role/kiff-phone-claim"},
 {"Sid":"TheSecretsItReadsToday","Effect":"Allow","Action":"secretsmanager:GetSecretValue","Resource":$reads}
]}
POLICY
}

# tafs_deploy_boundary REGION ACCOUNT: the deploy role (tafs-github-deploy, the
# production environment only). Its own policy, deploy-tafs-cloud: both
# functions' code, nothing else. It never runs a function: the Upgrade does, under
# its own role and environment.
tafs_deploy_boundary() {
  local region=$1 account=$2
  local fn="arn:aws:lambda:$region:$account:function"
  cat <<POLICY
{"Version":"2012-10-17","Statement":[
 {"Sid":"DeployTheFunctions","Effect":"Allow","Action":["lambda:UpdateFunctionCode","lambda:GetFunction","lambda:GetFunctionConfiguration"],
  "Resource":["$fn:tafs-cloud","$fn:tafs-cloud-stream"]}
]}
POLICY
}

# tafs_release_boundary REGION ACCOUNT UPLOAD_KEY_ARN: the Android release role
# (tafs-android-release). Its own policy, read-upload-key: reading the upload key's
# secret and nothing else.
tafs_release_boundary() {
  local upload_key=$3
  cat <<POLICY
{"Version":"2012-10-17","Statement":[
 {"Sid":"TheUploadKey","Effect":"Allow","Action":"secretsmanager:GetSecretValue","Resource":"$upload_key"}
]}
POLICY
}

# infra_role_policy REGION ACCOUNT DESCRIBES: the Infra workflow's own role (tafs-github-infra).
# What infra/aws.sh does, on tafs's own names alone.
#
# Its IAM is the three roles by exact name, each made or given its policy only while
# it carries its own boundary. A run may attach one managed policy, AWS's
# AWSLambdaBasicExecutionRole, to the function's role alone. It can't change a role's
# trust (infra/aws.sh leaves an unchanged trust alone; a changed one is a person's),
# put or remove a boundary, write a boundary, or touch its own role. Nor can it open a new
# way into the functions (a permission, a URL) or run code on them the Runtime workflow
# didn't deploy (a layer): infra/aws.sh adds a missing permission or URL only in a
# person's run. It may pass only
# the function's role, and only to Lambda. GitHub's OIDC provider it may read, never
# make or change. It reads no secret's value: it describes only the secrets infra/aws.sh
# names in a policy (DESCRIBES, a JSON array of ARNs: the function's boundary's reads and
# the upload key, as infra/github-infra.sh found them), so a run never stops at one it may grant.
infra_role_policy() {
  local region=$1 account=$2 describes=$3
  local role="arn:aws:iam::$account:role"
  local lambda_role="$role/tafs-cloud-lambda" deploy_role="$role/tafs-github-deploy" release_role="$role/tafs-android-release"
  local policy="arn:aws:iam::$account:policy"
  local fn="arn:aws:lambda:$region:$account:function"
  local secret="arn:aws:secretsmanager:$region:$account:secret"
  cat <<POLICY
{"Version":"2012-10-17","Statement":[
 {"Sid":"ReadTheRolesAndBoundaries","Effect":"Allow","Action":["iam:GetRole","iam:GetRolePolicy","iam:ListAttachedRolePolicies","iam:GetPolicy","iam:GetPolicyVersion"],
  "Resource":["$lambda_role","$deploy_role","$release_role","$policy/tafs-lambda-boundary","$policy/tafs-deploy-boundary","$policy/tafs-release-boundary"]},
 {"Sid":"TheFunctionRoleUnderItsBoundary","Effect":"Allow","Action":["iam:CreateRole","iam:PutRolePolicy"],"Resource":"$lambda_role",
  "Condition":{"StringEquals":{"iam:PermissionsBoundary":"$policy/tafs-lambda-boundary"}}},
 {"Sid":"TheDeployRoleUnderItsBoundary","Effect":"Allow","Action":["iam:CreateRole","iam:PutRolePolicy"],"Resource":"$deploy_role",
  "Condition":{"StringEquals":{"iam:PermissionsBoundary":"$policy/tafs-deploy-boundary"}}},
 {"Sid":"TheReleaseRoleUnderItsBoundary","Effect":"Allow","Action":["iam:CreateRole","iam:PutRolePolicy"],"Resource":"$release_role",
  "Condition":{"StringEquals":{"iam:PermissionsBoundary":"$policy/tafs-release-boundary"}}},
 {"Sid":"TagTheRolesItMakes","Effect":"Allow","Action":"iam:TagRole","Resource":["$lambda_role","$deploy_role","$release_role"]},
 {"Sid":"OnlyTheBasicExecutionPolicy","Effect":"Allow","Action":"iam:AttachRolePolicy","Resource":"$lambda_role",
  "Condition":{"ArnEquals":{"iam:PolicyARN":"arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"}}},
 {"Sid":"PassTheFunctionRoleToLambda","Effect":"Allow","Action":"iam:PassRole","Resource":"$lambda_role",
  "Condition":{"StringEquals":{"iam:PassedToService":"lambda.amazonaws.com"}}},
 {"Sid":"ReadTheOidcProvider","Effect":"Allow","Action":"iam:GetOpenIDConnectProvider",
  "Resource":"arn:aws:iam::$account:oidc-provider/token.actions.githubusercontent.com"},
 {"Sid":"NeverItsOwnRole","Effect":"Deny","Action":"iam:*","Resource":"$role/tafs-github-infra"},
 {"Sid":"TheBoundariesStay","Effect":"Deny","Action":["iam:CreatePolicy","iam:CreatePolicyVersion","iam:SetDefaultPolicyVersion","iam:DeletePolicy",
   "iam:DeletePolicyVersion","iam:TagPolicy","iam:UntagPolicy"],"Resource":"*"},
 {"Sid":"NoWayAround","Effect":"Deny","Action":["iam:PutRolePermissionsBoundary","iam:DeleteRolePermissionsBoundary","iam:UpdateAssumeRolePolicy",
   "iam:DetachRolePolicy","iam:DeleteRolePolicy","iam:DeleteRole","iam:CreateOpenIDConnectProvider","iam:UpdateOpenIDConnectProviderThumbprint",
   "iam:AddClientIDToOpenIDConnectProvider","iam:DeleteOpenIDConnectProvider"],"Resource":"*"},
 {"Sid":"TheFunctions","Effect":"Allow","Action":["lambda:GetFunction","lambda:GetFunctionConfiguration","lambda:CreateFunction","lambda:UpdateFunctionCode",
   "lambda:UpdateFunctionConfiguration","lambda:GetFunctionUrlConfig","lambda:GetPolicy","lambda:TagResource"],
  "Resource":["$fn:tafs-cloud","$fn:tafs-cloud-stream"]},
 {"Sid":"NoLayers","Effect":"Deny","Action":["lambda:CreateFunction","lambda:UpdateFunctionConfiguration"],"Resource":"*",
  "Condition":{"ForAnyValue:StringLike":{"lambda:Layer":"*"}}},
 {"Sid":"NoNewWayIn","Effect":"Deny","Action":["lambda:AddPermission","lambda:CreateFunctionUrlConfig","lambda:UpdateFunctionUrlConfig"],"Resource":"*"},
 {"Sid":"TheConsentSweepAtDeploy","Effect":"Allow","Action":"lambda:InvokeFunction","Resource":"$fn:tafs-cloud"},
 {"Sid":"AgentsUrls","Effect":"Allow","Action":"lambda:GetFunctionUrlConfig","Resource":["$fn:agents","$fn:agents-kiffalerts"]},
 {"Sid":"TheNamesTable","Effect":"Allow","Action":["dynamodb:DescribeTable","dynamodb:CreateTable","dynamodb:TagResource","dynamodb:UpdateTimeToLive",
   "dynamodb:DescribeTimeToLive","dynamodb:UpdateContinuousBackups","dynamodb:DescribeContinuousBackups"],
  "Resource":"arn:aws:dynamodb:$region:$account:table/tafs-cloud-names"},
 {"Sid":"TheRecordsTableIsThere","Effect":"Allow","Action":"dynamodb:DescribeTable","Resource":"arn:aws:dynamodb:$region:$account:table/tafs-access-records"},
 {"Sid":"DescribeTheSecretsItGrants","Effect":"Allow","Action":"secretsmanager:DescribeSecret","Resource":$describes},
 {"Sid":"ThePushKeyPlaceholder","Effect":"Allow","Action":["secretsmanager:CreateSecret","secretsmanager:TagResource","secretsmanager:ReplicateSecretToRegions"],
  "Resource":"$secret:tafs/apns-key-*"},
 {"Sid":"TheTick","Effect":"Allow","Action":["events:PutRule","events:DescribeRule","events:PutTargets","events:ListTargetsByRule","events:RemoveTargets"],
  "Resource":"arn:aws:events:$region:$account:rule/tafs-cloud-deletions"},
 {"Sid":"TheLogGroups","Effect":"Allow","Action":["logs:CreateLogGroup","logs:PutRetentionPolicy"],
  "Resource":["arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud","arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud-stream",
   "arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud:*","arn:aws:logs:$region:$account:log-group:/aws/lambda/tafs-cloud-stream:*"]}
]}
POLICY
}
