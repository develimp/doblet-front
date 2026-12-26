const apiUrl = Cypress.expose('apiUrl')

let token
let tony
let morgan
let pepper
let maxMovementId
let balancesSnapshot = []
let restoreTonyEmail = false
let restoreMorganAuthorization = false
let sendReceiptCalls = 0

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

const selectMember = (label) => {
  pickOption('input[aria-label="Membre"]', label)
}

const card = (title) => cy.contains('.q-card__section', title).first().parent()

const row = (title, label) =>
  card(title)
    .find('.row.q-mt-sm')
    .filter((_, element) => Cypress.$(element).find('.col').first().text().trim() === label)

const rowInput = (title, label) => row(title, label).find('input[inputmode="decimal"]')

const expectRow = (title, label, assigned, payed, difference) => {
  row(title, label)
    .find('input')
    .should(($inputs) => {
      expect($inputs.eq(0).val()).to.eq(assigned)
      expect($inputs.eq(1).val()).to.eq(payed)
      expect($inputs.eq(2).val()).to.eq(difference)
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

const collectMovementRequests = (bodies) =>
  cy
    .intercept('POST', '**/members/*/movements', (request) => {
      bodies.push(request.body)
      request.continue()
    })
    .as('createMovement')

const collectFamilyPaymentRequests = (bodies) =>
  cy
    .intercept('POST', '**/family-payment', (request) => {
      bodies.push(request.body)
      request.continue()
    })
    .as('familyPayment')

// The receipt and email endpoints are simulated so accepting the dialog never
// reaches the real mail service and window.open does not launch a popup.
const stubReceiptFlow = () => {
  cy.intercept('POST', '**/movements/receipt/*', {
    statusCode: 200,
    body: 'PDF',
  }).as('receiptPdf')

  cy.intercept('POST', '**/movements/send-receipt/*', (request) => {
    sendReceiptCalls += 1
    request.reply({
      statusCode: 200,
      body: { message: 'Correu enviat correctament' },
    })
  }).as('sendReceipt')

  cy.window().then((win) => {
    cy.stub(win, 'open').as('windowOpen')
  })
}

describe('Member Payment', () => {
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
          morgan = members.find((member) => member.name === 'Morgan' && member.surname === 'Stark')
          pepper = members.find((member) => member.name === 'Pepper' && member.surname === 'Potts')
          expect(tony, 'seed member Tony Stark').to.exist
          expect(morgan, 'seed member Morgan Stark').to.exist
          expect(pepper, 'seed member Pepper Potts').to.exist
        })
      })
    })
  })

  beforeEach(() => {
    restoreTonyEmail = false
    restoreMorganAuthorization = false
    sendReceiptCalls = 0

    cy.viewport(1280, 900)
    cy.intercept('GET', '**/members*').as('getMembers')
    cy.login()
    cy.visit('/#/member/payment')
    cy.wait('@getMembers')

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
  })

  afterEach(() => {
    if (!token) return

    cy.request({
      url: `${apiUrl}/movements`,
      headers: authHeaders(),
    }).then((response) => {
      const created = response.body.filter((movement) => movement.id > maxMovementId)
      created.forEach((movement) => {
        cy.request({
          method: 'DELETE',
          url: `${apiUrl}/movements/${movement.id}`,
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

    if (restoreTonyEmail) {
      cy.request({
        method: 'PATCH',
        url: `${apiUrl}/members/${tony.id}`,
        headers: authHeaders(),
        body: { email: tony.email },
      })
    }

    if (restoreMorganAuthorization) {
      cy.request({
        method: 'PATCH',
        url: `${apiUrl}/members/${morgan.id}`,
        headers: authHeaders(),
        body: { isAuthorizationSigned: morgan.isAuthorizationSigned },
      })
    }
  })

  it('disables the member dependent controls until a member is selected', () => {
    cy.get('input[aria-label="Membre"]').should('be.visible')
    cy.get('input[aria-label="Familiar"]').should('be.disabled')
    card('Pagar').contains('button', 'PAGAR').should('be.disabled')
    card('Assignar').contains('button', 'Assignar').should('be.disabled')
    card('Pagar per familia').contains('button', 'PAGAR FAMÍLIA').should('be.disabled')
    rowInput('Pagar', 'Quota').should('be.disabled')
    card('Assignar').find('input[aria-label="Import"]').should('be.disabled')
    rowInput('Pagar per familia', 'Quota').should('be.disabled')

    selectMember('Tony Stark')

    cy.get('input[aria-label="Familiar"]').should('not.be.disabled')
    rowInput('Pagar', 'Quota').should('not.be.disabled')
  })

  it('loads the selected member balance', () => {
    selectMember('Tony Stark')

    expectRow('Pagar', 'Quota', '535.00 €', '120.00 €', '415.00 €')
    expectRow('Pagar', 'Loteria', '63.00 €', '63.00 €', '0.00 €')
    expectRow('Pagar', 'Rifa', '10.00 €', '0.00 €', '10.00 €')
    expectRow('Pagar', 'Totals', '608.00 €', '183.00 €', '425.00 €')
  })

  it('loads the balance of a different member', () => {
    selectMember('Morgan Stark')

    expectRow('Pagar', 'Quota', '140.00 €', '0.00 €', '140.00 €')
    expectRow('Pagar', 'Loteria', '0.00 €', '0.00 €', '0.00 €')
    expectRow('Pagar', 'Rifa', '0.00 €', '0.00 €', '0.00 €')
    expectRow('Pagar', 'Totals', '140.00 €', '0.00 €', '140.00 €')
  })

  it('selects a family member from the family selector', () => {
    selectMember('Tony Stark')
    expectRow('Pagar', 'Quota', '535.00 €', '120.00 €', '415.00 €')

    pickOption('input[aria-label="Familiar"]', 'Morgan Stark')

    expectRow('Pagar', 'Quota', '140.00 €', '0.00 €', '140.00 €')
  })

  it('lists the member and family movements or shows the empty state', () => {
    selectMember('Tony Stark')

    card('Moviments realitzats').find('tbody tr').should('have.length', 5)
    card('Moviments realitzats').contains('tbody tr', 'assignació nadal 2026').should('be.visible')
    card('Moviments realitzats').contains('tbody tr', 'benefici nadal 2026').should('be.visible')
    card('Moviments realitzats').contains('tbody tr', 'rifes').should('be.visible')
    card('Moviments família').find('tbody tr').should('have.length', 5)

    selectMember('Morgan Stark')

    card('Moviments realitzats')
      .contains("No s'han trobat moviments per aquest membre.")
      .should('be.visible')
    card('Moviments família').find('tbody tr').should('have.length', 5)
    card('Moviments família').contains('tbody tr', 'rifes').should('be.visible')

    selectMember('Pepper Potts')

    card('Moviments realitzats')
      .contains("No s'han trobat moviments per aquest membre.")
      .should('be.visible')
    card('Moviments família')
      .contains("No s'han trobat moviments per la família.")
      .should('be.visible')
  })

  it('pays the member fee in cash and cancels the email dialog', () => {
    stubReceiptFlow()
    selectMember('Tony Stark')

    rowInput('Pagar', 'Quota').clear().type('100').blur()
    card('Pagar')
      .find('[role="radio"][aria-label="Efectiu"]')
      .should('have.attr', 'aria-checked', 'true')

    const bodies = []
    collectMovementRequests(bodies)

    card('Pagar').contains('button', 'PAGAR').click()

    cy.contains('.q-dialog', 'Confirmar correu').should('be.visible')
    cy.get('.q-dialog input[aria-label="Correu electrònic"]').should(
      'have.value',
      'tony.stark@example.com',
    )
    cy.contains('Pagaments guardats correctament').should('be.visible')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.include({
        amount: 100,
        idType: 2,
        idConcept: 1,
        description: 'pagat en caixa',
      })
    })

    cy.contains('.q-dialog button', 'Cancelar').click()
    cy.get('.q-dialog').should('not.exist')
    cy.wait('@receiptPdf')
    cy.get('@windowOpen').should('have.been.called')
    cy.then(() => expect(sendReceiptCalls).to.eq(0))

    expectBalance(tony.id, { feeAssigned: 535, feePayed: 220 })
    expectRow('Pagar', 'Quota', '535.00 €', '220.00 €', '315.00 €')
    expectRow('Pagar', 'Totals', '608.00 €', '283.00 €', '325.00 €')
    rowInput('Pagar', 'Quota').should('have.value', '0.00')

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(1)
      expect(created[0]).to.deep.include({
        memberFk: tony.id,
        amount: 100,
        idType: 2,
        idConcept: 1,
        description: 'pagat en caixa',
      })
      expect(created[0].receiptNumber).to.be.a('number')
    })

    card('Moviments realitzats').contains('tbody tr', '100.00 €').should('be.visible')
    card('Moviments família').contains('tbody tr', '100.00 €').should('be.visible')
  })

  it('pays the member fee by bank without opening the email dialog', () => {
    stubReceiptFlow()
    selectMember('Tony Stark')

    rowInput('Pagar', 'Quota').clear().type('50').blur()
    card('Pagar').find('[role="radio"][aria-label="Banc"]').click()

    const bodies = []
    collectMovementRequests(bodies)

    card('Pagar').contains('button', 'PAGAR').click()
    cy.contains('Pagaments guardats correctament').should('be.visible')
    cy.get('.q-dialog').should('not.exist')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.include({
        amount: 50,
        idType: 2,
        idConcept: 1,
        description: 'pagat pel banc',
      })
    })
    cy.then(() => expect(sendReceiptCalls).to.eq(0))

    expectBalance(tony.id, { feeAssigned: 535, feePayed: 170 })
    expectRow('Pagar', 'Quota', '535.00 €', '170.00 €', '365.00 €')
    expectRow('Pagar', 'Totals', '608.00 €', '233.00 €', '375.00 €')

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(1)
      expect(created[0]).to.deep.include({
        memberFk: tony.id,
        amount: 50,
        idType: 2,
        idConcept: 1,
        description: 'pagat pel banc',
      })
      expect(created[0].receiptNumber).to.eq(null)
    })
  })

  it('pays several concepts at once and formats decimal amounts', () => {
    stubReceiptFlow()
    selectMember('Tony Stark')

    rowInput('Pagar', 'Quota').clear().type('12,50').blur()
    rowInput('Pagar', 'Quota').should('have.value', '12.50')
    row('Pagar', 'Totals').find('input').eq(3).should('have.value', '12.50 €')

    rowInput('Pagar', 'Quota').clear().type('50')
    rowInput('Pagar', 'Rifa').clear().type('10')
    row('Pagar', 'Totals').find('input').eq(3).should('have.value', '60.00 €')
    card('Pagar').find('[role="radio"][aria-label="Banc"]').click()

    const bodies = []
    collectMovementRequests(bodies)

    card('Pagar').contains('button', 'PAGAR').click()
    cy.contains('Pagaments guardats correctament').should('be.visible')

    cy.then(() => {
      expect(bodies).to.have.length(2)
      const byConcept = Object.fromEntries(bodies.map((body) => [body.idConcept, body]))
      expect(byConcept[1]).to.deep.include({
        amount: 50,
        idType: 2,
        description: 'pagat pel banc',
      })
      expect(byConcept[3]).to.deep.include({
        amount: 10,
        idType: 2,
        description: 'pagat pel banc',
      })
    })

    expectBalance(tony.id, {
      feeAssigned: 535,
      feePayed: 170,
      raffleAssigned: 10,
      rafflePayed: 10,
    })
    expectRow('Pagar', 'Quota', '535.00 €', '170.00 €', '365.00 €')
    expectRow('Pagar', 'Rifa', '10.00 €', '10.00 €', '0.00 €')
    expectRow('Pagar', 'Totals', '608.00 €', '243.00 €', '365.00 €')

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(2)
      expect(created.every((movement) => movement.receiptNumber === null)).to.eq(true)
    })
  })

  it('accepts the email dialog, updates the email and simulates sending the receipt', () => {
    restoreTonyEmail = true
    stubReceiptFlow()
    selectMember('Tony Stark')

    rowInput('Pagar', 'Quota').clear().type('20').blur()

    const bodies = []
    collectMovementRequests(bodies)

    card('Pagar').contains('button', 'PAGAR').click()
    cy.contains('.q-dialog', 'Confirmar correu').should('be.visible')

    cy.get('.q-dialog input[aria-label="Correu electrònic"]')
      .clear()
      .type('tony.updated@example.com')
    cy.contains('.q-dialog button', 'Acceptar').click()

    cy.wait('@sendReceipt').then((interception) => {
      expect(interception.request.url).to.include('/movements/send-receipt/1')
      expect(interception.request.body).to.deep.equal({
        pay_fee: 20,
        pay_lottery: 0,
        pay_raffle: 0,
      })
    })

    cy.wait('@receiptPdf')
    cy.contains('Rebut enviat i obert correctament!').should('be.visible')
    cy.get('.q-dialog').should('not.exist')
    cy.get('@windowOpen').should('have.been.called')
    cy.then(() => expect(sendReceiptCalls).to.eq(1))

    cy.request({
      url: `${apiUrl}/members/${tony.id}`,
      headers: authHeaders(),
    })
      .its('body.email')
      .should('eq', 'tony.updated@example.com')
    expectBalance(tony.id, { feePayed: 140 })
  })

  it('assigns a quota amount to the selected member', () => {
    selectMember('Pepper Potts')

    card('Assignar').contains('button', 'Assignar').should('be.disabled')
    card('Assignar').find('input[aria-label="Import"]').type('25')
    card('Assignar').find('input[aria-label="Descripció"]').type('Quota extra')

    const bodies = []
    collectMovementRequests(bodies)

    card('Assignar').contains('button', 'Assignar').should('not.be.disabled').click()
    cy.contains('Assignació guardada correctament').should('be.visible')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.include({
        amount: 25,
        idType: 1,
        idConcept: 1,
        description: 'Quota extra',
      })
    })

    expectBalance(pepper.id, { feeAssigned: 560, feePayed: 0 })
    expectRow('Pagar', 'Quota', '560.00 €', '0.00 €', '560.00 €')
    card('Assignar').find('input[aria-label="Import"]').should('have.value', '')
    card('Assignar').find('input[aria-label="Descripció"]').should('have.value', '')
    card('Moviments realitzats').contains('tbody tr', 'Quota extra').should('be.visible')

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(1)
      expect(created[0]).to.deep.include({
        memberFk: pepper.id,
        amount: 25,
        idType: 1,
        idConcept: 1,
        description: 'Quota extra',
      })
    })
  })

  it('assigns a raffle amount to the selected member', () => {
    selectMember('Pepper Potts')

    card('Assignar').find('[role="radio"]').should('have.length', 2)
    card('Assignar').contains('button', 'Assignar').should('be.disabled')
    card('Assignar').find('[role="radio"][aria-label="Rifa"]').click()
    card('Assignar').find('input[aria-label="Import"]').type('15')
    card('Assignar').find('input[aria-label="Descripció"]').type('Rifa extra')

    const bodies = []
    collectMovementRequests(bodies)

    card('Assignar').contains('button', 'Assignar').click()
    cy.contains('Assignació guardada correctament').should('be.visible')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.include({
        amount: 15,
        idType: 1,
        idConcept: 3,
        description: 'Rifa extra',
      })
    })

    expectBalance(pepper.id, { raffleAssigned: 15, feeAssigned: 535 })
    expectRow('Pagar', 'Rifa', '15.00 €', '0.00 €', '15.00 €')
  })

  it('shows the family balance totals for the selected member', () => {
    selectMember('Tony Stark')

    expectRow('Pagar per familia', 'Quota', '675.00 €', '120.00 €', '555.00 €')
    expectRow('Pagar per familia', 'Loteria', '63.00 €', '63.00 €', '0.00 €')
    expectRow('Pagar per familia', 'Rifa', '10.00 €', '0.00 €', '10.00 €')
    expectRow('Pagar per familia', 'Totals', '748.00 €', '183.00 €', '565.00 €')
  })

  it('pays the family balance and distributes the amount across members', () => {
    selectMember('Tony Stark')

    rowInput('Pagar per familia', 'Quota').clear().type('500')
    row('Pagar per familia', 'Totals').find('input').eq(3).should('have.value', '500.00 €')
    card('Pagar per familia').find('[role="radio"][aria-label="Banc"]').click()

    const bodies = []
    collectFamilyPaymentRequests(bodies)

    card('Pagar per familia').contains('button', 'PAGAR FAMÍLIA').click()
    cy.contains('Pagaments familiars guardats correctament').should('be.visible')
    cy.get('.q-dialog').should('not.exist')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal({
        familyFk: tony.familyFk,
        amount: 500,
        idConcept: 1,
        payMethod: 'bank',
      })
    })

    expectBalance(tony.id, { feeAssigned: 535, feePayed: 535 })
    expectBalance(morgan.id, { feeAssigned: 140, feePayed: 85 })
    expectBalance(pepper.id, { feeAssigned: 535, feePayed: 0 })

    expectRow('Pagar', 'Quota', '535.00 €', '535.00 €', '0.00 €')
    expectRow('Pagar per familia', 'Quota', '675.00 €', '620.00 €', '55.00 €')
    expectRow('Pagar per familia', 'Totals', '748.00 €', '683.00 €', '65.00 €')

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(2)
      const tonyPayment = created.find((movement) => movement.memberFk === tony.id)
      const morganPayment = created.find((movement) => movement.memberFk === morgan.id)
      expect(tonyPayment).to.deep.include({
        amount: 415,
        idType: 2,
        idConcept: 1,
        description: 'pagat pel banc',
      })
      expect(morganPayment).to.deep.include({
        amount: 85,
        idType: 2,
        idConcept: 1,
        description: 'pagat pel banc',
      })
      expect(tonyPayment.receiptNumber).to.eq(null)
      expect(morganPayment.receiptNumber).to.eq(null)
    })

    card('Moviments realitzats').contains('tbody tr', '415.00 €').should('be.visible')
    card('Moviments família').contains('tbody tr', '415.00 €').should('be.visible')
    card('Moviments família').contains('tbody tr', '85.00 €').should('be.visible')
  })

  it('pays the family raffle in cash and assigns a receipt number', () => {
    selectMember('Tony Stark')

    rowInput('Pagar per familia', 'Rifa').clear().type('10')
    card('Pagar per familia')
      .find('[role="radio"][aria-label="Efectiu"]')
      .should('have.attr', 'aria-checked', 'true')

    const bodies = []
    collectFamilyPaymentRequests(bodies)

    card('Pagar per familia').contains('button', 'PAGAR FAMÍLIA').click()
    cy.contains('Pagaments familiars guardats correctament').should('be.visible')
    cy.get('.q-dialog').should('not.exist')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal({
        familyFk: tony.familyFk,
        amount: 10,
        idConcept: 3,
        payMethod: 'cash',
      })
    })

    expectBalance(tony.id, { raffleAssigned: 10, rafflePayed: 10 })
    expectRow('Pagar', 'Rifa', '10.00 €', '10.00 €', '0.00 €')
    expectRow('Pagar per familia', 'Rifa', '10.00 €', '10.00 €', '0.00 €')

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(1)
      expect(created[0]).to.deep.include({
        memberFk: tony.id,
        amount: 10,
        idType: 2,
        idConcept: 3,
        description: 'pagat en caixa',
      })
      expect(created[0].receiptNumber).to.be.a('number')
    })
  })

  it('allocates the family payment remainder to the last member', () => {
    selectMember('Tony Stark')

    rowInput('Pagar per familia', 'Quota').clear().type('700')
    card('Pagar per familia').find('[role="radio"][aria-label="Banc"]').click()

    const bodies = []
    collectFamilyPaymentRequests(bodies)

    card('Pagar per familia').contains('button', 'PAGAR FAMÍLIA').click()
    cy.contains('Pagaments familiars guardats correctament').should('be.visible')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.include({
        familyFk: tony.familyFk,
        amount: 700,
        idConcept: 1,
        payMethod: 'bank',
      })
    })

    expectBalance(tony.id, { feePayed: 535 })
    expectBalance(morgan.id, { feeAssigned: 140, feePayed: 285 })
    expectRow('Pagar per familia', 'Quota', '675.00 €', '820.00 €', '-145.00 €')
    expectRow('Pagar per familia', 'Totals', '748.00 €', '883.00 €', '-135.00 €')

    getCreatedMovements().then((created) => {
      expect(created).to.have.length(3)
      const tonyPayments = created.filter((movement) => movement.memberFk === tony.id)
      const morganPayments = created.filter((movement) => movement.memberFk === morgan.id)
      expect(tonyPayments).to.have.length(1)
      expect(tonyPayments[0]).to.deep.include({ amount: 415, idType: 2, idConcept: 1 })
      expect(morganPayments.map((movement) => movement.amount).sort((a, b) => a - b)).to.deep.equal(
        [140, 145],
      )
      morganPayments.forEach((movement) => {
        expect(movement).to.deep.include({ idType: 2, idConcept: 1 })
      })
    })
  })

  it('warns about a minor without authorization and clears the warning when signed', () => {
    restoreMorganAuthorization = true
    selectMember('Tony Stark')

    cy.contains("⚠ Hi ha algun menor en la família sense l'autorització signada").should(
      'be.visible',
    )
    cy.get('.q-checkbox[aria-label="Autorització signada"]').should(
      'have.attr',
      'aria-checked',
      'true',
    )

    selectMember('Morgan Stark')
    cy.get('.q-checkbox[aria-label="Autorització signada"]').should(
      'have.attr',
      'aria-checked',
      'false',
    )

    cy.intercept('PATCH', '**/members/*').as('signAuthorization')
    cy.get('.q-checkbox[aria-label="Autorització signada"]').click()
    cy.wait('@signAuthorization')
      .its('request.body')
      .should('deep.equal', { isAuthorizationSigned: true })

    cy.contains("Signatura d'autorització actualitzada").should('be.visible')
    cy.contains("⚠ Hi ha algun menor en la família sense l'autorització signada").should(
      'not.exist',
    )
    cy.get('.q-checkbox[aria-label="Autorització signada"]').should(
      'have.attr',
      'aria-checked',
      'true',
    )

    cy.request({
      url: `${apiUrl}/members/${morgan.id}`,
      headers: authHeaders(),
    })
      .its('body.isAuthorizationSigned')
      .should('eq', true)

    selectMember('Tony Stark')
    cy.get('.q-checkbox[aria-label="Autorització signada"]').should(
      'have.attr',
      'aria-checked',
      'true',
    )
    cy.contains("⚠ Hi ha algun menor en la família sense l'autorització signada").should(
      'not.exist',
    )
  })
})
