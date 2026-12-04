import type { Route } from "./+types";
import type { LeadershipRole } from "./about";
import type { Resume } from "schemas";
import { log } from "#app/log";
import { usePromise } from "#utils";
import { aboutMe as aboutMeData } from "../../../data/about-me";
import { About } from "./about";

const EmptyResume: Resume = {
	about: {
		name: "",
		phoneNumber: "",
		emailAddress: "",
		location: "",
	},
	options: {
		order: ["Experience", "Education", "Projects"],
	},
	skills: [],
	sections: [],
};

// oxlint-disable max-lines-per-function -- Loader function is long but necessary for coverage.
export async function loader() {
	const resumeData: Promise<Resume> = new Promise((resolve) => {
		setTimeout(
			() =>
				resolve({
					// name: "Connor Bray",
					about: {
						phoneNumber: "(207) 272-6463",
						emailAddress: "connor@connorbray.net",
						location: "Boston, MA",
						name: "Connor Bray",
						// languages: ["C#", "TypeScript/JavaScript", "Python", "SQL", "C"],
						// technologies: ["Git", "React", "Terraform", "AWS", "Docker"],
						// interests: ["Distributed Computing", "Containerization", "Software Infrastructure"],
					},
					options: {
						order: ["Experience", "Education", "Projects"],
					},
					sections: [
						{
							title: "Experience",
							items: [
								{
									company: "Tyler Technologies",
									title: "Software Engineer",
									location: "Yarmouth, ME",
									startDate: "May 2021",
									endDate: "Present",
									about: [
										"Implemented multi-tenant architecture and concurrency optimizations in the E2E test runner, cutting execution time from 3 days to under 1 day (5x faster) and enabling scalable performance.",
										"Partnered with cross-functional teams to improve project organization and developer workflows in large-scale greenfield projects, increasing developer velocity and reducing onboarding friction.",
										"Led modernization of 3M+ lines of legacy code to a modern .NET stack, ensuring maintainability, performance, and functional parity.",
										"Built unit, regression, and E2E tests that reduced defects and safeguarded product stability.",
										"Mentored a team of 3+ engineers, introducing coding standards and best practices that improved code quality and team efficiency.",
										"Automated deployment pipelines, reducing manual steps and minimizing release errors.",
									],
								},
							],
						},
						{
							title: "Education",
							items: [
								{
									school: "University of Maine",
									location: "Orono, ME",
									degree: "B.S. Computer Science",
									startDate: "",
									endDate: "",
									about: ["Student Body President"],
								},
							],
						},
						{
							title: "Projects",
							items: [
								{
									name: "Linkedin Queens",
									description: "Solver for daily linkedin n-queens puzzle",
									about: [
										"Built an undirected graph-based and used constraint propagation to efficiently reduce search space.",
										"Deployed to AWS Lambda and Cloudflare Workers to run daily and publish results.",
										"Technologies: TypeScript, Playwright, AWS S3/Lambda, Cloudflare Workers.",
									],
								},
								{
									name: "HTML Resume",
									description:
										"Generates a resume from a JSON file using HTML/CSS and validate it with JSON schema validation.",
									about: [
										"Allows for pixel-perfect formatting and easy updating / maintainability",
										"You are likely viewing this resume as a PDF, but it was created using this project",
										"Technologies: HTML, CSS, TypeScript, React",
									],
								},
							],
						},
					],
					// career: [
					// 	{
					// 		company: "Tyler Technologies",
					// 		title: "Software Engineer",
					// 		location: "Yarmouth, ME",
					// 		startDate: "May 2021",
					// 		endDate: "Present",
					// 		about: [
					// 			"Implemented multi-tenant architecture and concurrency optimizations in the E2E test runner, cutting execution time from 3 days to under 1 day (5x faster) and enabling scalable performance.",
					// 			"Partnered with cross-functional teams to improve project organization and developer workflows in large-scale greenfield projects, increasing developer velocity and reducing onboarding friction.",
					// 			"Led modernization of 3M+ lines of legacy code to a modern .NET stack, ensuring maintainability, performance, and functional parity.",
					// 			"Built unit, regression, and E2E tests that reduced defects and safeguarded product stability.",
					// 			"Mentored a team of 3+ engineers, introducing coding standards and best practices that improved code quality and team efficiency.",
					// 			"Automated deployment pipelines, reducing manual steps and minimizing release errors.",
					// 		],
					// 	},
					// ],
					// education: [
					// 	{
					// 		school: "University of Maine",
					// 		location: "Orono, ME",
					// 		degree: "B.S. Computer Science",
					// 		startDate: "",
					// 		endDate: "",
					// 		about: ["Student Body President"],
					// 	},
					// ],
					// projects: [
					// 	{
					// 		name: "Linkedin Queens",
					// 		description: "Solver for daily linkedin n-queens puzzle",
					// 		about: [
					// 			"Built an undirected graph-based and used constraint propagation to efficiently reduce search space.",
					// 			"Deployed to AWS Lambda and Cloudflare Workers to run daily and publish results.",
					// 			"Technologies: TypeScript, Playwright, AWS S3/Lambda, Cloudflare Workers.",
					// 		],
					// 	},
					// 	{
					// 		name: "HTML Resume",
					// 		description:
					// 			"Generates a resume from a JSON file using HTML/CSS and validate it with JSON schema validation.",
					// 		about: [
					// 			"Allows for pixel-perfect formatting and easy updating / maintainability",
					// 			"You are likely viewing this resume as a PDF, but it was created using this project",
					// 			"Technologies: HTML, CSS, TypeScript, React",
					// 		],
					// 	},
					// ],
					skills: [
						{
							skillName: "Languages",
							skillList: ["C#", "TypeScript/JavaScript", "Python", "SQL", "C"],
						},
						{
							skillName: "Technologies",
							skillList: ["Git", "React", "Terraform", "AWS", "Docker"],
						},
						{
							skillName: "Interests",
							skillList: [
								"Distributed Computing",
								"Containerization",
								"Software Infrastructure",
							],
						},
					],
					// {
					// 	languages: ["C#", "TypeScript/JavaScript", "Python", "SQL", "C"],
					// 	technologies: ["Git", "React", "Terraform", "AWS", "Docker"],
					// 	interests: [
					// 		"Distributed Computing",
					// 		"Containerization",
					// 		"Software Infrastructure",
					// 	],
					// },
					// boardPositions: [],
				}),
			1,
		);
	});

	const leadershipRoles: LeadershipRole[] = [
		{
			id: 0,
			name: "University of Maine Alumni Association",
			position: "Board of Directors",
			logo: "/images/alumni-maine.png",
		},
	];

	return { resumeData, leadershipRoles, aboutMe: aboutMeData };
}

/**
 * On initial page load, fetch the data from the server and cache it in sessionStorage.
 *
 * On subsequent page loads, read the data from sessionStorage and return it.
 *
 * This function is used to improve performance by reducing the number of requests made to the server.
 */
export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
	// Check if the data is already cached in sessionStorage. Bump CACHE_VERSION whenever the
	// Resume shape changes, so tabs still holding data from an older deploy refetch it.
	const cacheKey = `about:${CACHE_VERSION}:${request.url}`;
	const cachedData = readCache(cacheKey);

	// If the data is cached, return it
	if (cachedData) {
		return cachedData;
	}

	// If the data is not cached, fetch it from the server
	const { resumeData, leadershipRoles, aboutMe } = await serverLoader();

	// Cache the data in sessionStorage for future use
	void resumeData.then((data) => {
		try {
			sessionStorage.setItem(
				cacheKey,
				JSON.stringify({ resumeData: data, leadershipRoles, aboutMe }),
			);
		} catch {
			// Storage full or blocked: skip caching.
		}
	});

	return { resumeData, leadershipRoles, aboutMe };
}

const CACHE_VERSION = "v3";

type AboutLoaderData = Awaited<ReturnType<typeof loader>>;
type CachedAboutData = Omit<AboutLoaderData, "resumeData"> & { resumeData: Resume };

/** Returns the cached loader data, or undefined when it is missing, unreadable or the wrong shape. */
function readCache(key: string): CachedAboutData | undefined {
	try {
		const raw = sessionStorage.getItem(key);
		if (!raw) {
			return undefined;
		}
		const parsed: unknown = JSON.parse(raw);
		if (isCachedAboutData(parsed)) {
			return parsed;
		}
		sessionStorage.removeItem(key);
	} catch {
		// Blocked storage or corrupt JSON: fall through and refetch.
	}
	return undefined;
}

function isCachedAboutData(value: unknown): value is CachedAboutData {
	if (typeof value !== "object" || value === null || !("resumeData" in value)) {
		return false;
	}
	const { resumeData } = value;
	return (
		typeof resumeData === "object" &&
		resumeData !== null &&
		"sections" in resumeData &&
		Array.isArray(resumeData.sections) &&
		"skills" in resumeData &&
		Array.isArray(resumeData.skills) &&
		"leadershipRoles" in value &&
		Array.isArray(value.leadershipRoles)
	);
}

function AboutRoute({ loaderData }: Route.ComponentProps) {
	const { data, error, loading } = usePromise<Resume>(loaderData.resumeData, EmptyResume);

	if (error) {
		log.error("Couldn't load resume data", { error });
	}

	return (
		<About
			resume={data}
			leadershipRoles={loaderData.leadershipRoles}
			aboutMe={loaderData.aboutMe}
			loading={loading}
		/>
	);
}

export default AboutRoute;
