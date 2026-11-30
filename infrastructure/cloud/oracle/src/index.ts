import { createVaultUnsealKey } from "./kms";
import { createVps } from "./vps";
import { Config } from "@pulumi/pulumi";

const { instance, vpsPublicIp, dataVolume, dataVolumeAttachment } = await createVps();
const vaultUnseal = await createVaultUnsealKey(
	new Config().require("compartmentId"),
	instance,
);

export const instanceId = instance.id;
export const publicIp = vpsPublicIp;
export const privateIp = instance.privateIp;
export const availabilityDomain = instance.availabilityDomain;
export const dataVolumeId = dataVolume.id;
export const dataVolumeAttachmentId = dataVolumeAttachment.id;
export const dataVolumeDevice = dataVolumeAttachment.device;
export const vaultUnsealKeyId = vaultUnseal.keyId;
export const vaultUnsealCryptoEndpoint = vaultUnseal.cryptoEndpoint;
export const vaultUnsealManagementEndpoint = vaultUnseal.managementEndpoint;
