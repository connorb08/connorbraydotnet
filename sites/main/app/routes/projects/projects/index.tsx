import { PageHeader } from "../../../../components/page-header";
import { ProjectGrid } from "../../../../components/project/project-grid";
import { projectsData } from "../../../../data/projects";
import style from "./projects.module.scss";

export default function Projects() {
	const projects = projectsData;

	return (
		<div className={style.projects}>
			<PageHeader
				path="~/projects"
				title="Projects"
				description="Here are some of the projects I've worked on. Each one showcases different technologies and approaches to solving real-world problems."
			/>

			<section className={style.projects__grid}>
				<h2 className={style.projects__sectionTitle}>
					Recent work <span className={style.projects__count}>{projects.length}</span>
				</h2>
				<ProjectGrid projects={projects} />
			</section>
		</div>
	);
}
