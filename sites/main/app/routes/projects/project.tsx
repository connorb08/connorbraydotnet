import type { ProjectLayoutProps } from "../../../components/project/layouts/shared";
import type { Route } from "./+types/project";
import type { ComponentType } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { FoodstopLayout } from "../../../components/project/layouts/fstop";
import { PortfolioLayout } from "../../../components/project/layouts/portfolio";
import { ResumeLayout } from "../../../components/project/layouts/resume";
import { ProjectDetail } from "../../../components/project/project-detail";
import { getProjectBySlug } from "../../../data/projects";
import { redirect } from "react-router";

export async function loader({ params }: LoaderFunctionArgs) {
	const { projectId } = params;

	if (!projectId) {
		return redirect("/projects");
	}

	const project = getProjectBySlug(projectId);

	if (!project) {
		return redirect("/projects");
	}

	return { project };
}

/** Each project gets its own page design; anything without one uses the generic detail page. */
const layouts: Record<string, ComponentType<ProjectLayoutProps>> = {
	portfolio: PortfolioLayout,
	resume: ResumeLayout,
	fstop: FoodstopLayout,
};

export default function ProjectDetailPage({ loaderData }: Route.ComponentProps) {
	const { project } = loaderData;
	const Layout = layouts[project.slug];
	if (Layout) {
		return <Layout project={project} />;
	}
	return (
		<ProjectDetail
			project={project}
			technologies={project.technologies}
			repositoryUrl={project.repositoryUrl}
			liveUrl={project.liveUrl}
			challenges={project.challenges}
			solutions={project.solutions}
			features={project.features}
		/>
	);
}
