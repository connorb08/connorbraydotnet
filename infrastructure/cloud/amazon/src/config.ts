import { getCallerIdentityOutput, getRegionOutput } from "@pulumi/aws";

const callerIdentity = getCallerIdentityOutput({});
export const awsConfig = {
	account: {
		accountId: callerIdentity.accountId,
	},
	region: getRegionOutput({}).apply((result) => result.region),
};
