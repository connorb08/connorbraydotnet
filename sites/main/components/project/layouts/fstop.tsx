import type { ProjectLayoutProps } from "./shared";
import style from "./fstop.module.scss";
import { BackLink, ProjectLinks } from "./shared";
import shared from "./shared.module.scss";

export function FoodstopLayout({ project }: ProjectLayoutProps) {
	const orders = project.challenges.map((challenge, i) => ({
		challenge,
		solution: project.solutions[i],
	}));

	return (
		<article className={style.page}>
			<div>
				<BackLink />
				<header className={style.hero}>
					<p className={style.hero__eyebrow}>Client work · Local food business</p>
					<h1 className={style.hero__title}>{project.name}</h1>
					<p className={style.hero__description}>{project.description}</p>
					<ProjectLinks project={project} />
				</header>
			</div>

			{project.features.length > 0 && (
				<section className={style.board}>
					<div className={style.board__header}>
						<h2 className={style.board__title}>On the menu</h2>
						<span className={style.board__note}>served fresh from the edge</span>
					</div>
					<ul className={style.menu}>
						{project.features.map((feature, index) => (
							<li key={feature} className={style.menu__item}>
								<span className={style.menu__name}>{feature}</span>
								<span className={style.menu__leader} aria-hidden />
								<span className={style.menu__price}>
									No. {String(index + 1).padStart(2, "0")}
								</span>
							</li>
						))}
					</ul>
				</section>
			)}

			{orders.length > 0 && (
				<section>
					<h2 className={shared.sectionTitle}>Orders up</h2>
					<div className={style.tickets}>
						{orders.map(({ challenge, solution }, index) => (
							<div key={challenge} className={style.ticket}>
								<span className={style.ticket__no}>#{index + 1}</span>
								<p className={style.ticket__ask}>{challenge}</p>
								<p className={style.ticket__answer}>{solution}</p>
							</div>
						))}
					</div>
				</section>
			)}

			<section>
				<h2 className={shared.sectionTitle}>Kitchen</h2>
				<p className={style.stack}>{project.technologies.join("  ·  ")}</p>
			</section>
		</article>
	);
}
