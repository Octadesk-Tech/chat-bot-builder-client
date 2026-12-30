import { chakra, Flex, Text } from '@chakra-ui/react'
import React, { useEffect, useMemo } from 'react'
import { useTypebotVariables } from 'contexts/TypebotContext'
import { OctaProperty, Variable } from 'models'
import { useWorkspace } from 'contexts/WorkspaceContext'

type Props = {
  variableId?: string
  property?: OctaProperty
}

export const WithVariableContent = ({ variableId, property }: Props) => {
  const variables = useTypebotVariables()
  const { createChatField } = useWorkspace()

  const hasValidVariableId = !!variableId && variableId.trim() !== ''

  const variable = useMemo(
    () =>
      hasValidVariableId
        ? variables?.find(
            (v) =>
              v.variableId === variableId ||
              v.id === variableId ||
              v.token === variableId
          )
        : undefined,
    [variables, variableId, hasValidVariableId]
  )

  // The variable exists only as a token on the step: it has to be created.
  const isMissingVariable =
    hasValidVariableId &&
    !!variables &&
    !variable &&
    !!property?.token &&
    property.token.trim() !== ''

  // Derived while rendering: as state set from an effect, the content
  // rendered twice each time it mounted.
  const variableName =
    variable?.token ?? (isMissingVariable ? property?.token ?? '' : '')

  useEffect(() => {
    if (isMissingVariable && property && variableId)
      createChatField(property, variableId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variables, variableId, property])

  if (!variableName || variableName.trim() === '') {
    return null
  }

  return (
    <Flex alignItems="center" gap={2}>
      <Text color="#5A6377" fontWeight="medium" whiteSpace="nowrap">
        Salvar resposta em
      </Text>
      <chakra.span
        display="inline-block"
        flex="1"
        bgColor="orange.400"
        color="white"
        rounded="md"
        py="0.5"
        px="1.5"
        fontSize="sm"
        fontWeight="medium"
        overflow="hidden"
        textOverflow="ellipsis"
        whiteSpace="nowrap"
      >
        {variableName}
      </chakra.span>
    </Flex>
  )
}
