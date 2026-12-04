import type { Route } from "./+types/index";
import { routes } from "#components/navigation/pages";
import { LinkButton } from "#components/ui/buttons/button";
import style from "./home.module.scss";
import { VscArrowRight } from "react-icons/vsc";
import { NavLink } from "react-router";

export function meta() {
	return [{ title: "Connor Bray" }, { name: "description", content: "connorbray.net" }];
}

const blurbs: Record<string, string> = {
	about: "Work experience, the tech I use every day, and skills I've picked up.",
	projects: "Web apps, open-source, and side projects I'm proud of.",
	gallery: "Birds, nature, and other moments that catch my eye.",
	contact: "Work, projects, or just to say hi.",
};

const sections = routes.filter((route) => route.id !== "home");

export default function Home(_: Route.ComponentProps) {
	return (
		<div className={style.home}>
			<section className={style.intro}>
				<h1 className={style.intro__title}>Connor Bray</h1>
				<p className={style.intro__role}>
					<span className={style.intro__role__accent}>Software Engineer</span>
					<span className={style.intro__role__sep} aria-hidden>
						·
					</span>
					<span>Boston, MA</span>
				</p>
				<p className={style.intro__body}>
					I love building software that helps people in their daily lives. I'm passionate
					about web and cloud technologies, and enjoy solving real problems through code.
					From front-end design to backend services and CI/CD, I focus on creating things
					that work well and are accessible to everyone.
				</p>
				<p className={style.intro__body}>
					Outside of work, I enjoy wildlife photography, staying active through gym
					workouts and hiking, and sharpening my mind with a game of chess.
				</p>
				<div className={style.intro__actions}>
					<LinkButton to="/projects" variant="primary">
						View projects
					</LinkButton>
					<LinkButton to="/contact" variant="highlight">
						Get in touch
					</LinkButton>
				</div>
			</section>

			<nav className={style.list} aria-label="Sections">
				{sections.map((route) => (
					<NavLink to={route.href} key={route.id} className={style.row} prefetch="intent">
						<span className={style.row__name}>{route.title}</span>
						<span className={style.row__text}>
							{blurbs[route.id] ?? route.description}
						</span>
						<VscArrowRight className={style.row__arrow} aria-hidden />
					</NavLink>
				))}
			</nav>
		</div>
	);
}
