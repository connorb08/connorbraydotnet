import type { ExtendedProject } from "../../../data/projects";
import style from "./shared.module.scss";
import { Button } from "components";
import { VscArrowLeft, VscGithub, VscLinkExternal } from "react-icons/vsc";
import { NavLink } from "react-router";

export type ProjectLayoutProps = { project: ExtendedProject };

export function BackLink() {
	return (
		<NavLink to="/projects" className={style.back}>
			<VscArrowLeft aria-hidden /> Projects
		</NavLink>
	);
}

export function ProjectLinks({ project }: ProjectLayoutProps) {
	return (
		<div className={style.links}>
			{project.liveUrl && (
				<Button
					variant="primary"
					nativeButton={false}
					render={
						<a
							href={project.liveUrl}
							target="_blank"
							rel="noopener noreferrer"
							aria-label="Visit site"
						/>
					}
				>
					Visit site <VscLinkExternal aria-hidden />
				</Button>
			)}
			{project.repositoryUrl && (
				<Button
					variant="secondary"
					nativeButton={false}
					render={
						<a
							href={project.repositoryUrl}
							target="_blank"
							rel="noopener noreferrer"
							aria-label="Source code"
						/>
					}
				>
					<VscGithub aria-hidden /> Source
				</Button>
			)}
		</div>
	);
}
