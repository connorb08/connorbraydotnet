import type { ButtonProps as BaseUIButtonProps } from "components";
import type { NavLinkProps } from "react-router";
import { Button as ComponentButton } from "components";
import { NavLink } from "react-router";

export type ButtonProps = BaseUIButtonProps;

export function Button(props: ButtonProps) {
	return <ComponentButton {...props} />;
}

/** `viewTransition` is left out: page transitions come from React's <ViewTransition> in the layout. */
export type LinkButtonProps = Omit<
	NavLinkProps,
	"className" | "style" | "children" | "viewTransition"
> &
	Omit<BaseUIButtonProps, "nativeButton" | "render"> & {
		children?: React.ReactNode;
	};

export function LinkButton({
	to,
	prefetch,
	end,
	caseSensitive,
	replace,
	state,
	preventScrollReset,
	relative,
	reloadDocument,
	discover,
	children,
	...buttonProps
}: LinkButtonProps) {
	return (
		<ComponentButton
			nativeButton={false}
			render={
				<NavLink
					to={to}
					prefetch={prefetch}
					end={end}
					caseSensitive={caseSensitive}
					replace={replace}
					state={state}
					preventScrollReset={preventScrollReset}
					relative={relative}
					reloadDocument={reloadDocument}
					discover={discover}
				/>
			}
			{...buttonProps}
		>
			{children}
		</ComponentButton>
	);
}
