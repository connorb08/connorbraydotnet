//#region Imports

import type { Cradle } from "../container";
import type { LifecyclePolicyDocument, RepositoryArgs } from "@pulumi/aws/ecr";
import type { ComponentResource, Unwrap } from "@pulumi/pulumi";
import { ecr } from "@pulumi/aws";
import { asFunction } from "awilix";

//#endregion Imports

//#region Types

/**
 * Resources created by the ECR resolver.
 */
export interface Repositories {
	root: ComponentResource;
	/** Repositories keyed by name, so declaration order never affects consumers. */
	repositories: Record<string, ecr.Repository>;
	policies: Record<string, ecr.RepositoryPolicy>;
	lifecyclePolicies: Record<string, ecr.LifecyclePolicy>;
}

//#endregion Types

//#region Exports

/**
 * Creates ECR repositories using the injected root and IAM policy.
 */
export const defineRepositories = asFunction(
	({ ecrRoot: root, iamResources: { repoPolicyJson } }: Cradle): Repositories => {
		const createdRepos: Record<string, ecr.Repository> = {};
		const createdPolicies: Record<string, ecr.RepositoryPolicy> = {};
		const createdLifecyclePolicies: Record<string, ecr.LifecyclePolicy> = {};

		// Create each repository with the shared defaults and attach its policy.
		for (const repo of repos) {
			const name = typeof repo === "string" ? repo : repo.name;
			const repoArgs = typeof repo === "string" ? { name } : { ...repo, name };
			let _;

			const repository = new ecr.Repository(
				name,
				{ ...defaults, ...repoArgs },
				{ parent: root },
			);

			const lifecyclePolicy = new ecr.LifecyclePolicy(
				`${name}-lifecycle-policy`,
				{
					repository: repository.name,
					policy: lifecyclePolicyDocument,
				},
				{ parent: repository },
			);

			const policy = new ecr.RepositoryPolicy(
				`${name}-policy`,
				{
					repository: repository.name,
					policy: repoPolicyJson.json,
				},
				{ parent: repository },
			);

			createdRepos[name] = repository;
			createdLifecyclePolicies[name] = lifecyclePolicy;
			createdPolicies[name] = policy;
		}

		return {
			root,
			repositories: createdRepos,
			policies: createdPolicies,
			lifecyclePolicies: createdLifecyclePolicies,
		};
	},
).singleton();

//#endregion Exports

//#region Repository configuration

const defaults: RepositoryArgs = {
	imageTagMutability: "IMMUTABLE_WITH_EXCLUSION",
	imageTagMutabilityExclusionFilters: [
		{
			filterType: "WILDCARD",
			filter: "latest",
		},
		{
			filterType: "WILDCARD",
			filter: "buildcache",
		},
	],
};

const lifecyclePolicyDocument: LifecyclePolicyDocument = {
	rules: [
		{
			rulePriority: 1,
			description: "Expire untagged images",
			selection: {
				tagStatus: "untagged",
				countType: "imageCountMoreThan",
				countNumber: 1,
			},
			action: {
				type: "expire",
			},
		},
	],
};

type RepositoryDefinition = string | (Unwrap<RepositoryArgs> & { name: string });

const repos: RepositoryDefinition[] = ["devenv", "devenv-base", "devenv-tools"];

//#endregion Repository configuration
