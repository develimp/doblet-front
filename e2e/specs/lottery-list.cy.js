const apiUrl = Cypress.expose('apiUrl')

let token
let tony
let pepper
let seedDrawId
let currentDrawId = null
let maxMovementId
let balancesSnapshot = []
let baselineLotteryIds = []
let baselineLotteryNameIds = []

const authHeaders = () => ({ Authorization: `Bearer ${token}` })

const pickOption = (inputSelector, label) => {
  cy.get(inputSelector).click()
  cy.get(inputSelector)
    .invoke('attr', 'aria-controls')
    .then((menuId) => {
      cy.get(`[id="${menuId}"]`).should('be.visible')
      cy.contains(`[id="${menuId}"] .q-item`, label).should('be.visible').click()
    })
}

const expectBalance = (memberId, expected) => {
  cy.request({
    url: `${apiUrl}/balances/${memberId}`,
    headers: authHeaders(),
  }).then((response) => {
    Object.entries(expected).forEach(([field, value]) => {
      expect(response.body[field], field).to.be.closeTo(value, 0.01)
    })
  })
}

const getCreatedMovements = () =>
  cy
    .request({
      url: `${apiUrl}/movements`,
      headers: authHeaders(),
    })
    .then((response) => response.body.filter((movement) => movement.id > maxMovementId))

const expectLotteryRow = (lotteryId, cells, unassigned) => {
  cy.get('tbody tr').should(($rows) => {
    const row = $rows.filter(
      (_, element) => Cypress.$(element).find('td').first().text().trim() === String(lotteryId),
    )
    expect(row, `row ${lotteryId}`).to.have.length(1)
    const $cells = row.find('td')
    Object.entries(cells).forEach(([index, text]) => {
      expect($cells.eq(Number(index)).text().trim(), `cell ${index}`).to.eq(text)
    })
    const warning = $cells.eq(12).text().trim()
    if (unassigned) {
      expect(warning, 'assignment warning').to.contain('⚠')
    } else {
      expect(warning, 'assignment warning').to.eq('')
    }
  })
}

const expectTotals = (expected) => {
  cy.get('.totals-summary > div').should(($divs) => {
    const texts = $divs.map((_, element) => Cypress.$(element).text().trim()).get()
    expect(texts).to.deep.equal([
      `Pap. masc.: ${expected.ticketsMale}`,
      `Pap. fem.: ${expected.ticketsFemale}`,
      `Pap. inf.: ${expected.ticketsChildish}`,
      `Dèc. masc: ${expected.tenthsMale}`,
      `Dèc fem.: ${expected.tenthsFemale}`,
      `Dèc inf: ${expected.tenthsChildish}`,
      `Total preu: ${expected.price} €`,
      `Total benefici: ${expected.benefit} €`,
      `Total: ${expected.total} €`,
    ])
  })
}

const createDrawWithRows = (description, rows) => {
  cy.request({
    method: 'POST',
    url: `${apiUrl}/lottery-names`,
    headers: authHeaders(),
    body: { description },
  }).then((response) => {
    currentDrawId = response.body.id
    cy.wrap(rows)
      .each((row) => {
        cy.request({
          method: 'POST',
          url: `${apiUrl}/lotteries`,
          headers: authHeaders(),
          body: {
            ...row,
            lotteryNameFk: currentDrawId,
          },
        })
      })
      .then(() => {
        cy.reload()
      })
  })
}

const unassignedRows = () => [
  {
    lotteryId: 91001,
    memberFk: tony.id,
    ticketsMale: 2,
    ticketsFemale: 1,
    ticketsChildish: 0,
    tenthsMale: 1,
    tenthsFemale: 0,
    tenthsChildish: 0,
  },
  {
    lotteryId: 91002,
    memberFk: pepper.id,
    ticketsMale: 0,
    ticketsFemale: 0,
    ticketsChildish: 1,
    tenthsMale: 0,
    tenthsFemale: 1,
    tenthsChildish: 0,
  },
]

const expectUnassignedRows = (unassigned) => {
  cy.get('tbody tr').should('have.length', 2)
  expectLotteryRow(
    91001,
    {
      0: '91001',
      1: 'Tony Stark',
      2: '2',
      3: '1',
      4: '0',
      5: '1',
      6: '0',
      7: '0',
      8: '32 €',
      9: '6 €',
      10: '38 €',
    },
    unassigned,
  )
  expectLotteryRow(
    91002,
    {
      0: '91002',
      1: 'Pepper Potts',
      2: '0',
      3: '0',
      4: '1',
      5: '0',
      6: '1',
      7: '0',
      8: '24 €',
      9: '4 €',
      10: '28 €',
    },
    unassigned,
  )
}

describe('Lottery List', () => {
  before(() => {
    cy.env(['userEmail', 'userPassword']).then((env) => {
      cy.request('POST', `${apiUrl}/login`, {
        email: env.userEmail,
        password: env.userPassword,
      }).then((response) => {
        token = response.body.token

        cy.request({
          url: `${apiUrl}/members`,
          headers: authHeaders(),
        }).then((membersResponse) => {
          const members = membersResponse.body
          tony = members.find((member) => member.name === 'Tony' && member.surname === 'Stark')
          pepper = members.find((member) => member.name === 'Pepper' && member.surname === 'Potts')
          expect(tony, 'seed member Tony Stark').to.exist
          expect(pepper, 'seed member Pepper Potts').to.exist
        })

        cy.request({
          url: `${apiUrl}/lottery-names`,
          headers: authHeaders(),
        }).then((namesResponse) => {
          const seedDraw = namesResponse.body.find(
            (lotteryName) => lotteryName.description === 'nadal',
          )
          expect(seedDraw, 'seed lottery name nadal').to.exist
          seedDrawId = seedDraw.id
        })
      })
    })
  })

  beforeEach(() => {
    currentDrawId = null

    cy.viewport(1280, 900)
    cy.intercept('GET', '**/members*').as('getMembers')
    cy.intercept('GET', '**/lottery-names*').as('getLotteryNames')
    cy.intercept('GET', '**/lotteries*').as('getLotteries')
    cy.login()
    cy.visit('/#/lottery/list')
    cy.wait(['@getMembers', '@getLotteryNames', '@getLotteries'])
    cy.contains('tbody tr', '45568').should('be.visible')

    cy.request({
      url: `${apiUrl}/movements`,
      headers: authHeaders(),
    }).then((response) => {
      maxMovementId = response.body.reduce((max, movement) => Math.max(max, movement.id), 0)
    })

    cy.request({
      url: `${apiUrl}/balances`,
      headers: authHeaders(),
    }).then((response) => {
      balancesSnapshot = response.body.map((balance) => ({
        memberFk: balance.memberFk,
        feeAssigned: balance.feeAssigned,
        feePayed: balance.feePayed,
        lotteryAssigned: balance.lotteryAssigned,
        lotteryPayed: balance.lotteryPayed,
        raffleAssigned: balance.raffleAssigned,
        rafflePayed: balance.rafflePayed,
      }))
    })

    cy.request({
      url: `${apiUrl}/lotteries`,
      headers: authHeaders(),
    }).then((response) => {
      baselineLotteryIds = response.body.map((lottery) => lottery.id)
    })

    cy.request({
      url: `${apiUrl}/lottery-names`,
      headers: authHeaders(),
    }).then((response) => {
      baselineLotteryNameIds = response.body.map((lotteryName) => lotteryName.id)
    })
  })

  afterEach(() => {
    if (!token) return

    cy.request({
      url: `${apiUrl}/movements`,
      headers: authHeaders(),
    })
      .then((response) => {
        const created = response.body.filter((movement) => movement.id > maxMovementId)
        return cy.wrap(created).each((movement) => {
          cy.request({
            method: 'DELETE',
            url: `${apiUrl}/movements/${movement.id}`,
            headers: authHeaders(),
          })
        })
      })
      .then(() => cy.request({ url: `${apiUrl}/lotteries`, headers: authHeaders() }))
      .then((response) => {
        const created = response.body.filter((lottery) => !baselineLotteryIds.includes(lottery.id))
        return cy.wrap(created).each((lottery) => {
          cy.request({
            method: 'DELETE',
            url: `${apiUrl}/lotteries/${lottery.id}`,
            headers: authHeaders(),
          })
        })
      })
      .then(() => cy.request({ url: `${apiUrl}/lottery-names`, headers: authHeaders() }))
      .then((response) => {
        const created = response.body.filter(
          (lotteryName) => !baselineLotteryNameIds.includes(lotteryName.id),
        )
        return cy.wrap(created).each((lotteryName) => {
          cy.request({
            method: 'DELETE',
            url: `${apiUrl}/lottery-names/${lotteryName.id}`,
            headers: authHeaders(),
          })
        })
      })

    balancesSnapshot.forEach((balance) => {
      const { memberFk, ...body } = balance
      cy.request({
        method: 'PATCH',
        url: `${apiUrl}/balances/${memberFk}`,
        headers: authHeaders(),
        body,
      })
    })
  })

  it('shows the seed draw with its participations and totals', () => {
    expectLotteryRow(
      45568,
      {
        0: '45568',
        1: 'Tony Stark',
        2: '5',
        3: '3',
        4: '0',
        5: '1',
        6: '0',
        7: '0',
        8: '52 €',
        9: '11 €',
        10: '63 €',
      },
      false,
    )
    cy.get('tbody tr').should('have.length', 1)
    expectTotals({
      ticketsMale: 5,
      ticketsFemale: 3,
      ticketsChildish: 0,
      tenthsMale: 1,
      tenthsFemale: 0,
      tenthsChildish: 0,
      price: 52,
      benefit: 11,
      total: 63,
    })
    cy.contains('button', 'Assignar pendents').should('not.be.disabled')
    cy.get('input[aria-label="ID Sorteig"]').should('have.value', '')
    cy.get('input[aria-label="Pap. masc."]').should('have.value', '0')
  })

  it('rejects an empty lottery name', () => {
    let createCalls = 0
    cy.intercept('POST', '**/lottery-names', (request) => {
      createCalls += 1
      request.continue()
    })

    cy.get('input[aria-label="Nou sorteig"]').type('   ')
    cy.get('input[aria-label="Nou sorteig"]').closest('.q-field').find('button').click()

    cy.contains('El nom del sorteig no pot estar buit').should('be.visible')
    cy.then(() => expect(createCalls).to.eq(0))
  })

  it('creates a new lottery name and switches between existing draws', () => {
    const bodies = []
    cy.intercept('POST', '**/lottery-names', (request) => {
      bodies.push(request.body)
      request.continue()
    }).as('createLotteryName')

    cy.get('input[aria-label="Nou sorteig"]').type('reis')
    cy.get('input[aria-label="Nou sorteig"]').closest('.q-field').find('button').click()
    cy.wait('@createLotteryName').its('response.statusCode').should('eq', 200)

    cy.request({
      url: `${apiUrl}/lottery-names`,
      headers: authHeaders(),
    }).then((response) => {
      const created = response.body.find((lotteryName) => lotteryName.description === 'reis')
      expect(created, 'created lottery name').to.exist
      expect(created.fallaYearFk).to.eq(2027)
    })

    cy.then(() => {
      expect(bodies).to.deep.equal([{ description: 'reis' }])
    })
    cy.contains('Sorteig creat correctament!').should('be.visible')
    cy.get('input[aria-label="Nou sorteig"]').should('have.value', '')
    cy.contains("No s'han trobat sortejos.").should('be.visible')
    cy.get('.totals-summary').should('not.exist')

    pickOption('input[aria-label="Sorteig"]', 'nadal 2027')
    expectLotteryRow(
      45568,
      {
        0: '45568',
        1: 'Tony Stark',
        2: '5',
        3: '3',
        4: '0',
        5: '1',
        6: '0',
        7: '0',
        8: '52 €',
        9: '11 €',
        10: '63 €',
      },
      false,
    )
    expectTotals({
      ticketsMale: 5,
      ticketsFemale: 3,
      ticketsChildish: 0,
      tenthsMale: 1,
      tenthsFemale: 0,
      tenthsChildish: 0,
      price: 52,
      benefit: 11,
      total: 63,
    })

    pickOption('input[aria-label="Sorteig"]', 'reis 2027')
    cy.contains("No s'han trobat sortejos.").should('be.visible')
    cy.get('.totals-summary').should('not.exist')
  })

  it('adds a participation and calculates price, benefit and totals', () => {
    const bodies = []
    cy.intercept('POST', '**/lotteries', (request) => {
      bodies.push(request.body)
      request.continue()
    }).as('createLottery')

    cy.get('input[aria-label="ID Sorteig"]').type('90001')
    pickOption('input[aria-label="Faller"]', 'Pepper Potts')
    cy.get('input[aria-label="Pap. masc."]').clear().type('1')
    cy.get('input[aria-label="Pap. fem."]').clear().type('2')
    cy.get('input[aria-label="Pap. inf."]').clear().type('3')
    cy.get('input[aria-label="Déc. masc."]').clear().type('1')
    cy.get('input[aria-label="Déc. fem."]').clear().type('2')
    cy.get('input[aria-label="Déc. inf."]').clear().type('1')

    cy.contains('button', 'Afegir sorteig').click()
    cy.wait('@createLottery')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.include({
        lotteryId: 90001,
        memberFk: pepper.id,
        ticketsMale: 1,
        ticketsFemale: 2,
        ticketsChildish: 3,
        tenthsMale: 1,
        tenthsFemale: 2,
        tenthsChildish: 1,
        lotteryNameFk: seedDrawId,
      })
    })
    cy.contains('Sorteig afegit correctament!').should('be.visible')

    cy.get('tbody tr').should('have.length', 2)
    expectLotteryRow(
      90001,
      {
        0: '90001',
        1: 'Pepper Potts',
        2: '1',
        3: '2',
        4: '3',
        5: '1',
        6: '2',
        7: '1',
        8: '104 €',
        9: '18 €',
        10: '122 €',
      },
      true,
    )
    expectLotteryRow(
      45568,
      {
        0: '45568',
        1: 'Tony Stark',
        2: '5',
        3: '3',
        4: '0',
        5: '1',
        6: '0',
        7: '0',
        8: '52 €',
        9: '11 €',
        10: '63 €',
      },
      false,
    )
    expectTotals({
      ticketsMale: 6,
      ticketsFemale: 5,
      ticketsChildish: 3,
      tenthsMale: 2,
      tenthsFemale: 2,
      tenthsChildish: 1,
      price: 156,
      benefit: 29,
      total: 185,
    })

    cy.request({
      url: `${apiUrl}/lotteries`,
      headers: authHeaders(),
    }).then((response) => {
      const created = response.body.find(
        (lottery) => lottery.lotteryNameFk === seedDrawId && lottery.lotteryId === 90001,
      )
      expect(created, 'created lottery').to.exist
      expect(created).to.include({
        memberFk: pepper.id,
        price: 104,
        benefit: 18,
        isAssigned: false,
      })
    })

    cy.get('input[aria-label="ID Sorteig"]').should('have.value', '0')
    cy.get('input[aria-label="Pap. masc."]').should('have.value', '0')
    cy.get('input[aria-label="Déc. inf."]').should('have.value', '0')
  })

  it('shows an error when the lottery id already exists in the draw', () => {
    cy.get('input[aria-label="ID Sorteig"]').type('45568')
    pickOption('input[aria-label="Faller"]', 'Tony Stark')

    cy.intercept('POST', '**/lotteries', (request) => {
      request.continue()
    }).as('createLottery')

    cy.contains('button', 'Afegir sorteig').click()
    cy.wait('@createLottery').its('response.statusCode').should('be.gte', 400)

    cy.contains('Error al afegir sorteig').should('be.visible')
    cy.get('tbody tr').should('have.length', 1)
    expectTotals({
      ticketsMale: 5,
      ticketsFemale: 3,
      ticketsChildish: 0,
      tenthsMale: 1,
      tenthsFemale: 0,
      tenthsChildish: 0,
      price: 52,
      benefit: 11,
      total: 63,
    })
  })

  it('asks for confirmation before assigning and does nothing when cancelled', () => {
    createDrawWithRows('premi', unassignedRows())

    expectUnassignedRows(true)
    expectTotals({
      ticketsMale: 2,
      ticketsFemale: 1,
      ticketsChildish: 1,
      tenthsMale: 1,
      tenthsFemale: 1,
      tenthsChildish: 0,
      price: 56,
      benefit: 10,
      total: 66,
    })
    expectBalance(tony.id, { feePayed: 120, lotteryAssigned: 63, lotteryPayed: 63 })
    expectBalance(pepper.id, { feePayed: 0, lotteryAssigned: 0, lotteryPayed: 0 })

    let assignCalls = 0
    cy.intercept('POST', '**/lottery-names/*/assign', (request) => {
      assignCalls += 1
      request.continue()
    })

    cy.contains('button', 'Assignar pendents').click()
    cy.contains('.q-dialog', 'Confirmar assignació').should('be.visible')
    cy.contains('.q-dialog', 'Vols assignar tots els registres pendents').should('be.visible')
    cy.contains('.q-dialog button', 'Cancel·lar').click()
    cy.get('.q-dialog').should('not.exist')

    cy.then(() => expect(assignCalls).to.eq(0))
    expectUnassignedRows(true)
    expectBalance(tony.id, { feePayed: 120, lotteryAssigned: 63 })
    expectBalance(pepper.id, { feePayed: 0, lotteryAssigned: 0 })
    getCreatedMovements().then((created) => {
      expect(created).to.have.length(0)
    })
  })

  it('assigns the pending lottery amounts to the member balance and fee benefit', () => {
    createDrawWithRows('extra', unassignedRows())

    expectUnassignedRows(true)
    expectBalance(tony.id, {
      feeAssigned: 535,
      feePayed: 120,
      lotteryAssigned: 63,
      lotteryPayed: 63,
    })
    expectBalance(pepper.id, {
      feeAssigned: 535,
      feePayed: 0,
      lotteryAssigned: 0,
      lotteryPayed: 0,
    })

    cy.intercept('POST', '**/lottery-names/*/assign', (request) => {
      request.continue()
    }).as('assignLottery')

    cy.contains('button', 'Assignar pendents').click()
    cy.contains('.q-dialog button', "D'acord").click()
    cy.wait('@assignLottery').then((interception) => {
      expect(interception.response.statusCode).to.eq(200)
      expect(interception.response.body.success).to.eq(true)
    })
    cy.contains('Loteria assignada correctament!').should('be.visible')

    expectUnassignedRows(false)
    expectBalance(tony.id, {
      feeAssigned: 535,
      feePayed: 126,
      lotteryAssigned: 101,
      lotteryPayed: 63,
    })
    expectBalance(pepper.id, {
      feeAssigned: 535,
      feePayed: 4,
      lotteryAssigned: 28,
      lotteryPayed: 0,
    })

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(4)
      const findMovement = (memberFk, idType, idConcept) =>
        created.find(
          (movement) =>
            movement.memberFk === memberFk &&
            movement.idType === idType &&
            movement.idConcept === idConcept,
        )

      expect(findMovement(tony.id, 2, 1)).to.deep.include({
        amount: 6,
        description: 'benefici extra 2027',
        receiptNumber: null,
      })
      expect(findMovement(tony.id, 1, 2)).to.deep.include({
        amount: 38,
        description: 'assignació extra 2027',
        receiptNumber: null,
      })
      expect(findMovement(pepper.id, 2, 1)).to.deep.include({
        amount: 4,
        description: 'benefici extra 2027',
        receiptNumber: null,
      })
      expect(findMovement(pepper.id, 1, 2)).to.deep.include({
        amount: 28,
        description: 'assignació extra 2027',
        receiptNumber: null,
      })
      created.forEach((movement) => {
        expect(movement.fallaYearFk).to.eq(2027)
      })
    })

    // Assigning again does not duplicate movements.
    cy.then(() =>
      cy.request({
        method: 'POST',
        url: `${apiUrl}/lottery-names/${currentDrawId}/assign`,
        headers: authHeaders(),
      }),
    ).then((response) => {
      expect(response.body.success).to.eq(true)
    })
    getCreatedMovements().then((created) => {
      expect(created).to.have.length(4)
    })
    expectBalance(tony.id, { feePayed: 126, lotteryAssigned: 101 })
    expectBalance(pepper.id, { feePayed: 4, lotteryAssigned: 28 })
  })
})
