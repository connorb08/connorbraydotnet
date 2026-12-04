import type { ExtendedProject } from "../../../data/projects";
import style from "./style.module.scss";
import { VscArrowRight } from "react-icons/vsc";
import { NavLink } from "react-router";

interface ProjectPreviewCardProps {
	project: ExtendedProject;
}

const MAX_TECH = 4;

export default function ProjectPreviewCard({ project }: ProjectPreviewCardProps) {
	return (
		<NavLink
			to={project.path ?? `/projects/${project.slug}`}
			className={style.previewCard}
		>
			<h3 className={style.previewCard__title}>
				{project.name}
				<VscArrowRight className={style.previewCard__arrow} aria-hidden />
			</h3>
			{project.description && (
				<p className={style.previewCard__description}>{project.description}</p>
			)}
			{project.technologies.length > 0 && (
				<p className={style.previewCard__tech}>
					{project.technologies.slice(0, MAX_TECH).join(" · ")}
				</p>
			)}
		</NavLink>
	);
}
