import { useTokens, Tokens } from '../theme'

interface Props {
    /** Receives the Experience theme tokens and returns what to render. */
    children: (tokens: Tokens) => any
}

/**
 * Lets a class component read the Experience theme. A class cannot call the
 * `useTokens()` hook itself, so it renders this small function component and
 * draws its interface inside the callback (WIDGETHANDOFF 11.2).
 */
export default function ThemeScope (props: Props) {
    return props.children(useTokens())
}
